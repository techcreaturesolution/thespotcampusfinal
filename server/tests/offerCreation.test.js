import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_user from "../src/modules/auth/user.model.js";
import CompanyRecruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_candidate_advancement from "../src/modules/interview/candidateAdvancement.model.js";
import tbl_round_history_event from "../src/modules/interview/roundHistoryEvent.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import tbl_offer, { tbl_offer_counter } from "../src/modules/offer/offer.model.js";
import {
  buildOfferSnapshot,
  createOffer,
  generateOfferNumber,
  listOffers,
  updateOfferDraft,
  validateOfferTerms,
} from "../src/modules/offer/offer.service.js";
import { OFFER_STATUS, RECRUITER_PERMISSIONS } from "../src/utils/constants.js";

const origAppFindById = tbl_application.findById;
const origJobFindById = tbl_jobpost.findById;
const origCompanyFindById = tbl_company.findById;
const origStudentFindById = tbl_student.findById;
const origTpoFindById = tbl_tpo.findById;
const origUserFindOne = tbl_user.findOne;
const origRecruiterFindOne = CompanyRecruiter.findOne;
const origDriveFindById = PlacementDrive.findById;
const origAdvFindOne = tbl_candidate_advancement.findOne;
const origHistFindOne = tbl_round_history_event.findOne;
const origHistCreate = tbl_round_history_event.create;
const origAuditCreate = tbl_audit_log.create;
const origNotifCreate = Notification.create;
const origOfferFindOne = tbl_offer.findOne;
const origOfferFindById = tbl_offer.findById;
const origOfferFind = tbl_offer.find;
const origOfferCreate = tbl_offer.create;
const origCounterUpdate = tbl_offer_counter.findOneAndUpdate;

afterEach(() => {
  tbl_application.findById = origAppFindById;
  tbl_jobpost.findById = origJobFindById;
  tbl_company.findById = origCompanyFindById;
  tbl_student.findById = origStudentFindById;
  tbl_tpo.findById = origTpoFindById;
  tbl_user.findOne = origUserFindOne;
  CompanyRecruiter.findOne = origRecruiterFindOne;
  PlacementDrive.findById = origDriveFindById;
  tbl_candidate_advancement.findOne = origAdvFindOne;
  tbl_round_history_event.findOne = origHistFindOne;
  tbl_round_history_event.create = origHistCreate;
  tbl_audit_log.create = origAuditCreate;
  Notification.create = origNotifCreate;
  tbl_offer.findOne = origOfferFindOne;
  tbl_offer.findById = origOfferFindById;
  tbl_offer.find = origOfferFind;
  tbl_offer.create = origOfferCreate;
  tbl_offer_counter.findOneAndUpdate = origCounterUpdate;
});

describe("S8-01 Offer Creation Engine, Lifecycle, Security & Concurrency", () => {
  it("validates offer terms, builds immutable snapshots, and generates atomic offer numbers", async () => {
    assert.throws(() => validateOfferTerms({ ctc: -5 }, {}), /job title/i);
    assert.throws(
      () => validateOfferTerms({ job_title: "SDE", ctc: -100 }, {}),
      /non-negative/,
    );
    assert.throws(
      () => validateOfferTerms({ job_title: "SDE", joining_date: "bad-date" }, {}),
      /joining_date/,
    );

    const terms = validateOfferTerms(
      { job_title: "Backend Engineer", ctc: 1200000, fixed_compensation: 1000000, location: "Pune" },
      { job_type: "FULL_TIME", job_work_mode: "HYBRID" },
    );
    const snap = buildOfferSnapshot({
      company: { _id: "c1", company_name: "Acme Corp" },
      job: { _id: "j1" },
      drive: { _id: "d1", name: "Campus Drive 2026" },
      student: { _id: "s1", student_name: "Aarav", student_email: "aarav@example.com" },
      application: { _id: "a1" },
      terms,
    });
    assert.equal(snap.company_name, "Acme Corp");
    assert.equal(snap.compensation.ctc, 1200000);
    assert.equal(snap.candidate_name, "Aarav");

    let seq = 0;
    tbl_offer_counter.findOneAndUpdate = async () => {
      seq += 1;
      return { seq };
    };
    const n1 = await generateOfferNumber(new mongoose.Types.ObjectId(), new Date("2026-06-01T00:00:00Z"));
    const n2 = await generateOfferNumber(new mongoose.Types.ObjectId(), new Date("2026-06-01T00:00:00Z"));
    assert.equal(n1, "OFF-2026-000001");
    assert.equal(n2, "OFF-2026-000002");
  });

  it("enforces final-selection eligibility, idempotency, draft editing, concurrency, and RBAC/IDOR protection", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const compA = new mongoose.Types.ObjectId();
    const compB = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const appId = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();
    const tpoActor = { userId: String(tpoId), role: "TPO", instituteId: String(instA) };

    const appState = {
      _id: appId,
      institute_id: instA,
      job_id: jobId,
      student_id: studentId,
      placement_drive_id: driveId,
      canonical_status: "SELECTED",
      round_status: "all_cleared",
      final_result: "selected",
    };

    const storedOffers = [];
    const historyEvents = [];
    const notifications = [];
    let counterSeq = 0;

    tbl_application.findById = async () => ({ ...appState });
    tbl_jobpost.findById = async () => ({
      _id: jobId,
      institute_id: instA,
      job_company_id: compA,
      job_title: "Software Engineer",
      job_type: "FULL_TIME",
      job_work_mode: "ONSITE",
    });
    tbl_company.findById = async () => ({ _id: compA, company_name: "TechCorp" });
    tbl_student.findById = async () => ({
      _id: studentId,
      institute_id: instA,
      student_name: "Priya",
      student_email: "priya@example.com",
    });
    PlacementDrive.findById = async () => ({ _id: driveId, name: "2026 Drive" });
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });
    tbl_offer_counter.findOneAndUpdate = async () => {
      counterSeq += 1;
      return { seq: counterSeq };
    };
    tbl_audit_log.create = async (doc) => doc;
    Notification.create = async (doc) => {
      notifications.push(doc);
      return doc;
    };
    tbl_round_history_event.findOne = async () => null;
    tbl_round_history_event.create = async (doc) => {
      historyEvents.push(doc);
      return doc;
    };

    tbl_offer.findOne = async (q) => {
      if (q.idempotency_key) {
        return storedOffers.find((o) => o.idempotency_key === q.idempotency_key) || null;
      }
      if (q.status?.$in) {
        return (
          storedOffers.find(
            (o) =>
              String(o.application_id) === String(q.application_id) &&
              q.status.$in.includes(o.status),
          ) || null
        );
      }
      return null;
    };
    tbl_offer.create = async (doc) => {
      const saved = {
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        toObject() {
          return { ...this };
        },
        async save() {
          return this;
        },
      };
      storedOffers.push(saved);
      return saved;
    };
    tbl_offer.findById = async (id) =>
      storedOffers.find((o) => String(o._id) === String(id)) || null;
    tbl_offer.find = async (filter) =>
      storedOffers.filter((o) => {
        if (filter.institute_id && String(o.institute_id) !== String(filter.institute_id)) return false;
        if (filter.company_id && String(o.company_id) !== String(filter.company_id)) return false;
        return true;
      });

    // 1. Unauthenticated / Student / Evaluator blocked
    await assert.rejects(
      () => createOffer({ application_id: appId }, null),
      (err) => err.statusCode === 401,
    );
    await assert.rejects(
      () => createOffer({ application_id: appId }, { userId: String(studentId), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    // 2. Recruiter without MANAGE_OFFERS blocked
    const recId = new mongoose.Types.ObjectId();
    tbl_user.findOne = () => ({
      lean: async () => ({ _id: recId, role: "Recruiter", user_status: "ACTIVE" }),
    });
    CompanyRecruiter.findOne = () => ({
      lean: async () => ({
        _id: new mongoose.Types.ObjectId(),
        company_id: compA,
        user_id: recId,
        status: "ACTIVE",
        permissions: [RECRUITER_PERMISSIONS.VIEW_CANDIDATES],
      }),
    });
    await assert.rejects(
      () => createOffer({ application_id: appId }, { userId: String(recId), role: "Recruiter" }),
      (err) => err.statusCode === 403,
    );

    // 3. Cross-institute TPO blocked even with forged institute_id
    tbl_tpo.findById = async () => ({ _id: new mongoose.Types.ObjectId(), institute_id: instB });
    await assert.rejects(
      () =>
        createOffer(
          { application_id: appId, institute_id: String(instA) },
          { userId: String(new mongoose.Types.ObjectId()), role: "TPO", instituteId: String(instB) },
        ),
      (err) => err.statusCode === 403,
    );

    // Restore valid TPO for instA
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });

    // 4. Non-selected / Withdrawn / Rejected applications blocked (409)
    appState.canonical_status = "INTERVIEW";
    appState.round_status = "in_progress";
    appState.final_result = "pending";
    await assert.rejects(
      () => createOffer({ application_id: appId }, tpoActor),
      (err) => err.statusCode === 409 && err.code === "NOT_FINAL_SELECTED",
    );

    appState.canonical_status = "WITHDRAWN";
    appState.round_status = "withdrawn";
    await assert.rejects(
      () => createOffer({ application_id: appId }, tpoActor),
      (err) => err.statusCode === 409,
    );

    // Restore SELECTED state
    appState.canonical_status = "SELECTED";
    appState.round_status = "all_cleared";
    appState.final_result = "selected";

    // 5. Mismatched company_id blocked (400)
    await assert.rejects(
      () => createOffer({ application_id: appId, company_id: String(compB) }, tpoActor),
      (err) => err.statusCode === 400,
    );

    // 6. Successful DRAFT offer creation
    const created = await createOffer(
      {
        application_id: appId,
        ctc: 1500000,
        fixed_compensation: 1200000,
        joining_location: "Bengaluru",
        save_as_draft: true,
        idempotency_key: "idem-offer-1",
      },
      tpoActor,
    );
    assert.equal(created.idempotent_replay, false);
    assert.equal(created.offer.status, OFFER_STATUS.DRAFT);
    assert.match(created.offer.offer_number, /^OFF-\d{4}-000001$/);
    assert.equal(created.offer.offer_snapshot.company_name, "TechCorp");
    assert.equal(historyEvents.length, 1);
    assert.equal(notifications.length, 0); // Draft must NOT notify candidate

    // 7. Idempotency replay returns same offer without duplicating
    const replay = await createOffer(
      {
        application_id: appId,
        ctc: 1500000,
        idempotency_key: "idem-offer-1",
      },
      tpoActor,
    );
    assert.equal(replay.idempotent_replay, true);
    assert.equal(storedOffers.length, 1);

    // 8. Duplicate active offer without matching idempotency key blocked (409)
    await assert.rejects(
      () => createOffer({ application_id: appId, ctc: 1600000 }, tpoActor),
      (err) => err.statusCode === 409 && err.code === "DUPLICATE_OFFER",
    );

    // 9. Update draft with optimistic version check
    await assert.rejects(
      () => updateOfferDraft(created.offer._id, { ctc: 1700000, expected_version: 99 }, tpoActor),
      (err) => err.statusCode === 409,
    );
    const updated = await updateOfferDraft(
      created.offer._id,
      { ctc: 1700000, expected_version: 1 },
      tpoActor,
    );
    assert.equal(updated.ctc, 1700000);
    assert.equal(updated.offer_version, 2);

    // 10. Tenant-scoped listOffers hides instA offers from instB
    const listA = await listOffers({}, tpoActor);
    assert.equal(listA.offers.length, 1);

    tbl_tpo.findById = async () => ({ _id: new mongoose.Types.ObjectId(), institute_id: instB });
    const listB = await listOffers({}, { userId: "tpoB", role: "TPO", instituteId: String(instB) });
    assert.equal(listB.offers.length, 0);
  });
});
