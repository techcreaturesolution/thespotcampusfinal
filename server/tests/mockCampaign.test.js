import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_mock_placement_campaign, {
  MOCK_CAMPAIGN_STATUS,
  MOCK_DECISION_STATUS,
  MOCK_OFFER_STATUS,
  MOCK_REGISTRATION_STATUS,
  MOCK_STAGE_TYPE,
  tbl_mock_campaign_evaluation,
  tbl_mock_campaign_job,
  tbl_mock_campaign_offer,
  tbl_mock_campaign_progress,
  tbl_mock_campaign_registration,
  tbl_mock_campaign_stage,
  tbl_mock_campaign_stage_assignment,
} from "../src/modules/mockCampaign/mockCampaign.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import {
  advanceStudentStage,
  archiveMockCampaign,
  assignStageAssessment,
  bulkRegisterForMockCampaign,
  cancelMockCampaign,
  configureCampaignStages,
  createMockCampaign,
  evaluateStudentCampaignEligibility,
  generateMockOffer,
  getEvaluatorMockAssignments,
  getMockCampaignAnalytics,
  getStudentMockCampaignDashboard,
  publishMockCampaign,
  recordStageEvaluation,
  registerForMockCampaign,
  respondToMockOffer,
  scheduleMockStageInterview,
} from "../src/modules/mockCampaign/mockCampaign.service.js";

const originals = {
  campCreate: tbl_mock_placement_campaign.create,
  campFindOne: tbl_mock_placement_campaign.findOne,
  campFindById: tbl_mock_placement_campaign.findById,
  campFind: tbl_mock_placement_campaign.find,
  jobCreate: tbl_mock_campaign_job.create,
  jobDeleteMany: tbl_mock_campaign_job.deleteMany,
  regCreate: tbl_mock_campaign_registration.create,
  regFindOne: tbl_mock_campaign_registration.findOne,
  regFind: tbl_mock_campaign_registration.find,
  regCount: tbl_mock_campaign_registration.countDocuments,
  stageCreate: tbl_mock_campaign_stage.create,
  stageDeleteMany: tbl_mock_campaign_stage.deleteMany,
  stageFindById: tbl_mock_campaign_stage.findById,
  stageFind: tbl_mock_campaign_stage.find,
  assignCreate: tbl_mock_campaign_stage_assignment.create,
  assignFindOne: tbl_mock_campaign_stage_assignment.findOne,
  assignFind: tbl_mock_campaign_stage_assignment.find,
  evalCreate: tbl_mock_campaign_evaluation.create,
  evalFind: tbl_mock_campaign_evaluation.find,
  progCreate: tbl_mock_campaign_progress.create,
  progFindOne: tbl_mock_campaign_progress.findOne,
  progFind: tbl_mock_campaign_progress.find,
  offerCreate: tbl_mock_campaign_offer.create,
  offerFindOne: tbl_mock_campaign_offer.findOne,
  offerFind: tbl_mock_campaign_offer.find,
  companyFindById: tbl_company.findById,
  studentFindById: tbl_student.findById,
  tpoFindById: tbl_tpo.findById,
  notifCreate: tbl_notification.create,
};

afterEach(() => {
  tbl_mock_placement_campaign.create = originals.campCreate;
  tbl_mock_placement_campaign.findOne = originals.campFindOne;
  tbl_mock_placement_campaign.findById = originals.campFindById;
  tbl_mock_placement_campaign.find = originals.campFind;
  tbl_mock_campaign_job.create = originals.jobCreate;
  tbl_mock_campaign_job.deleteMany = originals.jobDeleteMany;
  tbl_mock_campaign_registration.create = originals.regCreate;
  tbl_mock_campaign_registration.findOne = originals.regFindOne;
  tbl_mock_campaign_registration.find = originals.regFind;
  tbl_mock_campaign_registration.countDocuments = originals.regCount;
  tbl_mock_campaign_stage.create = originals.stageCreate;
  tbl_mock_campaign_stage.deleteMany = originals.stageDeleteMany;
  tbl_mock_campaign_stage.findById = originals.stageFindById;
  tbl_mock_campaign_stage.find = originals.stageFind;
  tbl_mock_campaign_stage_assignment.create = originals.assignCreate;
  tbl_mock_campaign_stage_assignment.findOne = originals.assignFindOne;
  tbl_mock_campaign_stage_assignment.find = originals.assignFind;
  tbl_mock_campaign_evaluation.create = originals.evalCreate;
  tbl_mock_campaign_evaluation.find = originals.evalFind;
  tbl_mock_campaign_progress.create = originals.progCreate;
  tbl_mock_campaign_progress.findOne = originals.progFindOne;
  tbl_mock_campaign_progress.find = originals.progFind;
  tbl_mock_campaign_offer.create = originals.offerCreate;
  tbl_mock_campaign_offer.findOne = originals.offerFindOne;
  tbl_mock_campaign_offer.find = originals.offerFind;
  tbl_company.findById = originals.companyFindById;
  tbl_student.findById = originals.studentFindById;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_notification.create = originals.notifCreate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-05 Mock Placement Campaigns Service", () => {
  test("createMockCampaign validates, blocks duplicate codes, enforces RBAC, and sets is_simulated=true", async () => {
    const instId = oid();
    const tpoActor = { userId: String(oid()), role: "TPO", instituteId: String(instId) };

    await assert.rejects(
      () =>
        createMockCampaign(
          {
            campaign_title: "Student Try",
            campaign_code: "C1",
            mock_company_name: "SimCo",
            start_date: "2026-12-10T10:00:00Z",
            end_date: "2026-12-12T10:00:00Z",
          },
          { userId: String(oid()), role: "Student" },
        ),
      /Only Admin, TPO, or College/i,
    );

    tbl_mock_placement_campaign.findOne = async () => ({ _id: oid(), campaign_code: "MOCK_26" });
    await assert.rejects(
      () =>
        createMockCampaign(
          {
            campaign_title: "Mock Drive",
            campaign_code: "MOCK_26",
            mock_company_name: "SimCo",
            start_date: "2026-12-10T10:00:00Z",
            end_date: "2026-12-12T10:00:00Z",
          },
          tpoActor,
        ),
      /already exists/i,
    );

    tbl_mock_placement_campaign.findOne = async () => null;
    tbl_mock_placement_campaign.create = async (d) => ({ _id: oid(), ...d });

    const created = await createMockCampaign(
      {
        campaign_title: "TCS Simulated Drive",
        campaign_code: "mock_tcs_26",
        mock_company_name: "TCS (Simulated)",
        start_date: "2026-12-10T10:00:00Z",
        end_date: "2026-12-15T10:00:00Z",
      },
      tpoActor,
    );
    assert.equal(created.campaign_code, "MOCK_TCS_26");
    assert.equal(created.is_simulated, true);
    assert.equal(created.status, MOCK_CAMPAIGN_STATUS.DRAFT);
  });

  test("publish, cancel, archive, and Step 4 eligibility engine integration work", async () => {
    const instId = oid();
    const campId = oid();
    const branchCS = oid();
    const branchME = oid();
    const actor = { userId: String(oid()), role: "Admin", instituteId: String(instId) };

    const campDoc = {
      _id: campId,
      institute_id: instId,
      status: MOCK_CAMPAIGN_STATUS.DRAFT,
      department_ids: [branchCS],
      save: async function () {
        return this;
      },
    };
    tbl_mock_placement_campaign.findById = async () => campDoc;

    const pub = await publishMockCampaign(String(campId), actor);
    assert.equal(pub.status, MOCK_CAMPAIGN_STATUS.REGISTRATION_OPEN);

    const eligPass = evaluateStudentCampaignEligibility(campDoc, { branch_id: branchCS });
    assert.equal(eligPass.eligible, true);

    const eligFail = evaluateStudentCampaignEligibility(campDoc, { branch_id: branchME });
    assert.equal(eligFail.eligible, false);
    assert.match(eligFail.reasons[0], /Department is not targeted/i);

    const cancelled = await cancelMockCampaign(String(campId), actor);
    assert.equal(cancelled.status, MOCK_CAMPAIGN_STATUS.CANCELLED);

    const archived = await archiveMockCampaign(String(campId), actor);
    assert.equal(archived.status, MOCK_CAMPAIGN_STATUS.ARCHIVED);
  });

  test("registerForMockCampaign enforces duplicate prevention, eligibility, waitlist capacity, and bulk registration", async () => {
    const instId = oid();
    const campId = oid();
    const stuId = oid();
    const branchCS = oid();

    const campDoc = {
      _id: campId,
      institute_id: instId,
      campaign_title: "Sim Drive",
      status: MOCK_CAMPAIGN_STATUS.REGISTRATION_OPEN,
      department_ids: [branchCS],
      max_capacity: 1,
      is_deleted: false,
    };
    tbl_mock_placement_campaign.findById = async () => campDoc;
    tbl_mock_campaign_registration.findOne = async () => ({
      _id: oid(),
      status: MOCK_REGISTRATION_STATUS.REGISTERED,
    });

    await assert.rejects(
      () => registerForMockCampaign(String(campId), {}, { userId: String(stuId), role: "Student" }),
      /already registered/i,
    );

    // Waitlist when capacity is reached
    tbl_mock_campaign_registration.findOne = async () => null;
    tbl_mock_campaign_registration.countDocuments = async () => 1;
    tbl_student.findById = async () => ({ _id: stuId, branch_id: branchCS });
    tbl_mock_campaign_registration.create = async (d) => ({ _id: oid(), ...d });
    tbl_mock_campaign_progress.create = async (d) => ({ _id: oid(), ...d });
    tbl_notification.create = async (n) => n;

    const reg = await registerForMockCampaign(
      String(campId),
      {},
      { userId: String(stuId), role: "Student" },
    );
    assert.equal(reg.status, MOCK_REGISTRATION_STATUS.WAITLISTED);

    const bulk = await bulkRegisterForMockCampaign(
      String(campId),
      { student_ids: [String(oid()), String(oid())] },
      { userId: String(oid()), role: "TPO", instituteId: String(instId) },
    );
    assert.equal(bulk.registeredCount, 2);
  });

  test("stages, assessment linking, interview scheduling, evaluator scoring, auto-progression, and mock offers work in isolation", async () => {
    const instId = oid();
    const campId = oid();
    const stuId = oid();
    const evalId = oid();
    const unauthEvalId = oid();
    const stageId = oid();
    const mockTestId = oid();

    const adminActor = { userId: String(oid()), role: "Admin", instituteId: String(instId) };
    const campDoc = {
      _id: campId,
      institute_id: instId,
      campaign_title: "Full Sim Drive",
      mock_company_name: "SimTech",
      is_deleted: false,
    };
    tbl_mock_placement_campaign.findById = async () => campDoc;
    tbl_mock_campaign_stage.deleteMany = async () => ({});
    tbl_mock_campaign_stage.create = async (d) => ({ _id: stageId, ...d });

    const stages = await configureCampaignStages(
      String(campId),
      [
        {
          stage_name: "Technical Interview",
          stage_type: MOCK_STAGE_TYPE.TECHNICAL_INTERVIEW,
          qualifying_marks: 60,
          max_marks: 100,
          progression_mode: "AUTOMATIC",
        },
      ],
      adminActor,
    );
    assert.equal(stages.length, 1);

    const stageDoc = {
      ...stages[0],
      save: async function () {
        return this;
      },
    };
    tbl_mock_campaign_stage.findById = async () => stageDoc;
    const linked = await assignStageAssessment(
      String(campId),
      String(stageId),
      { mock_test_id: String(mockTestId) },
      adminActor,
    );
    assert.equal(String(linked.mock_test_id), String(mockTestId));

    tbl_mock_campaign_stage_assignment.create = async (d) => ({ _id: oid(), ...d });
    tbl_notification.create = async (n) => n;
    const interview = await scheduleMockStageInterview(
      String(campId),
      String(stageId),
      { student_id: String(stuId), evaluator_id: String(evalId), interview_mode: "ONLINE" },
      adminActor,
    );
    assert.equal(interview.status, "SCHEDULED");

    tbl_mock_campaign_stage_assignment.find = async () => [interview];
    const myAssigns = await getEvaluatorMockAssignments({ userId: String(evalId), role: "Evaluator" });
    assert.equal(myAssigns.assignments.length, 1);

    // Unassigned evaluator blocked
    tbl_mock_campaign_stage_assignment.findOne = async () => null;
    await assert.rejects(
      () =>
        recordStageEvaluation(
          String(campId),
          String(stageId),
          { student_id: String(stuId), score: 85 },
          { userId: String(unauthEvalId), role: "Evaluator" },
        ),
      /Only assigned evaluators/i,
    );

    // Assigned evaluator submits -> automatic progression
    tbl_mock_campaign_stage_assignment.findOne = async () => interview;
    tbl_mock_campaign_evaluation.create = async (d) => ({ _id: oid(), ...d });
    const progDoc = {
      campaign_id: campId,
      student_id: stuId,
      current_stage_sequence: 1,
      overall_status: "IN_PROGRESS",
      audit_trail: [],
      save: async function () {
        return this;
      },
    };
    tbl_mock_campaign_progress.findOne = async () => progDoc;

    const evaluation = await recordStageEvaluation(
      String(campId),
      String(stageId),
      { student_id: String(stuId), score: 85, feedback: "Strong problem solving" },
      { userId: String(evalId), role: "Evaluator" },
    );
    assert.equal(evaluation.decision, MOCK_DECISION_STATUS.QUALIFIED);
    assert.equal(progDoc.current_stage_sequence, 2);
    assert.equal(progDoc.audit_trail.length, 1);

    // Manual advance to MOCK_SELECTED & Simulated Mock Offer
    await advanceStudentStage(
      String(campId),
      String(stuId),
      { decision: MOCK_DECISION_STATUS.MOCK_SELECTED, reason: "Final round cleared" },
      adminActor,
    );
    assert.equal(progDoc.overall_status, "MOCK_SELECTED");

    let offerDoc = null;
    tbl_mock_campaign_offer.create = async (d) => {
      offerDoc = {
        _id: oid(),
        ...d,
        save: async function () {
          return this;
        },
      };
      return offerDoc;
    };
    const offer = await generateMockOffer(
      String(campId),
      { student_id: String(stuId), job_role: "SDE-1", simulated_package_lpa: 10 },
      adminActor,
    );
    assert.equal(offer.is_simulated, true);
    assert.equal(offer.status, MOCK_OFFER_STATUS.ISSUED);

    tbl_mock_campaign_offer.findOne = async () => offerDoc;
    const accepted = await respondToMockOffer(String(campId), "ACCEPTED", {
      userId: String(stuId),
      role: "Student",
    });
    assert.equal(accepted.status, MOCK_OFFER_STATUS.ACCEPTED);
  });

  test("Student dashboard and campaign analytics compute isolated mock metrics", async () => {
    const instId = oid();
    const campId = oid();
    const stuId = oid();

    tbl_mock_placement_campaign.find = async () => [
      {
        _id: campId,
        campaign_title: "Analytics Drive",
        mock_company_name: "SimCorp",
        status: MOCK_CAMPAIGN_STATUS.ONGOING,
      },
    ];
    tbl_mock_placement_campaign.findById = async () => ({
      _id: campId,
      institute_id: instId,
      campaign_title: "Analytics Drive",
      is_deleted: false,
    });
    tbl_mock_campaign_registration.find = async () => [
      { campaign_id: campId, student_id: stuId, status: MOCK_REGISTRATION_STATUS.REGISTERED },
    ];
    tbl_mock_campaign_progress.find = async () => [
      { campaign_id: campId, student_id: stuId, current_stage_sequence: 2, overall_status: "MOCK_SELECTED" },
    ];
    tbl_mock_campaign_offer.find = async () => [
      { campaign_id: campId, student_id: stuId, status: MOCK_OFFER_STATUS.ACCEPTED },
    ];
    tbl_mock_campaign_stage.find = async () => [{ _id: oid() }];
    tbl_mock_campaign_evaluation.find = async () => [{ _id: oid() }];

    const stuDash = await getStudentMockCampaignDashboard({}, { userId: String(stuId), role: "Student" });
    assert.equal(stuDash.available.length, 1);
    assert.equal(stuDash.registered.length, 1);
    assert.equal(stuDash.ongoing.length, 1);

    const analytics = await getMockCampaignAnalytics(String(campId), {
      userId: String(oid()),
      role: "Admin",
      instituteId: String(instId),
    });
    assert.equal(analytics.is_simulated, true);
    assert.equal(analytics.total_registered, 1);
    assert.equal(analytics.mock_selected_count, 1);
    assert.equal(analytics.selection_ratio_percentage, 100);
  });
});
