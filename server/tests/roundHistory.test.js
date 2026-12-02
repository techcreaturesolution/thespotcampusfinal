import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_round_history_event from "../src/modules/interview/roundHistoryEvent.model.js";
import {
  computeTimeInStageAnalytics,
  exportApplicationRoundHistoryCsv,
  filterHistoryForRole,
  getApplicationRoundHistory,
  getStageRoundHistory,
  recordRoundHistoryEvent,
  sortEventsChronologically,
} from "../src/modules/interview/roundHistory.service.js";
import { ROUND_HISTORY_VISIBILITY } from "../src/utils/constants.js";

const origAppFindById = tbl_application.findById;
const origExamFindById = tbl_exam.findById;
const origHistFind = tbl_round_history_event.find;
const origHistFindOne = tbl_round_history_event.findOne;
const origHistCreate = tbl_round_history_event.create;

afterEach(() => {
  tbl_application.findById = origAppFindById;
  tbl_exam.findById = origExamFindById;
  tbl_round_history_event.find = origHistFind;
  tbl_round_history_event.findOne = origHistFindOne;
  tbl_round_history_event.create = origHistCreate;
});

describe("S7-14 Round History Timeline & Analytics", () => {
  it("records idempotent append-only events and sorts chronologically with deterministic tie-breakers", async () => {
    const appId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const store = [];

    tbl_round_history_event.findOne = async ({ event_key }) =>
      store.find((e) => e.event_key === event_key) || null;
    tbl_round_history_event.create = async (doc) => {
      const saved = { _id: new mongoose.Types.ObjectId(), ...doc };
      store.push(saved);
      return saved;
    };

    const e1 = await recordRoundHistoryEvent({
      application_id: appId,
      student_id: studentId,
      event_type: "DECISION_FINALIZED",
      title: "Decision Finalized",
      event_timestamp: "2026-12-02T10:00:00Z",
      sequence: 2,
      event_key: "DECISION:1",
    });
    const e1Dup = await recordRoundHistoryEvent({
      application_id: appId,
      student_id: studentId,
      event_type: "DECISION_FINALIZED",
      title: "Decision Finalized",
      event_key: "DECISION:1",
    });
    const e0 = await recordRoundHistoryEvent({
      application_id: appId,
      student_id: studentId,
      event_type: "SCORE_SUBMITTED",
      title: "Score Submitted",
      event_timestamp: "2026-12-02T10:00:00Z",
      sequence: 1,
      event_key: "SCORE:1",
    });

    assert.equal(store.length, 2);
    assert.equal(String(e1._id), String(e1Dup._id));

    const sorted = sortEventsChronologically([e1, e0]);
    assert.equal(sorted[0].event_type, "SCORE_SUBMITTED");
    assert.equal(sorted[1].event_type, "DECISION_FINALIZED");
  });

  it("enforces role-based visibility, strips internal fields for students, and computes time-in-stage", () => {
    const events = [
      {
        _id: "1",
        stage_id: "st1",
        round_type: "TECHNICAL_INTERVIEW",
        event_type: "STAGE_STARTED",
        title: "Interview Started",
        event_timestamp: "2026-12-02T10:00:00Z",
        visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE,
        actor_id: "u1",
        actor_role: "TPO",
      },
      {
        _id: "2",
        stage_id: "st1",
        round_type: "TECHNICAL_INTERVIEW",
        event_type: "SCORE_SUBMITTED",
        title: "Internal Score",
        event_timestamp: "2026-12-02T11:00:00Z",
        visibility: ROUND_HISTORY_VISIBILITY.INTERNAL,
        metadata: { override_reason: "Secret" },
      },
      {
        _id: "3",
        stage_id: "st1",
        round_type: "TECHNICAL_INTERVIEW",
        event_type: "DECISION_FINALIZED",
        title: "Result Published",
        event_timestamp: "2026-12-02T12:00:00Z",
        visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE,
        metadata: { override_reason: "Confidential", decision: "PASS" },
      },
    ];

    const studentView = filterHistoryForRole(events, "Student");
    assert.equal(studentView.length, 2);
    assert.equal(studentView[0].actor_id, undefined);
    assert.equal(studentView[1].metadata.override_reason, undefined);
    assert.equal(studentView[1].metadata.decision, "PASS");

    const tpoView = filterHistoryForRole(events, "TPO");
    assert.equal(tpoView.length, 3);

    const timeAnalytics = computeTimeInStageAnalytics(events);
    assert.equal(timeAnalytics.length, 1);
    assert.equal(timeAnalytics[0].duration_hours, 2);
  });

  it("enforces IDOR/tenant isolation on candidate history, stage history, and CSV export", async () => {
    const instId = new mongoose.Types.ObjectId();
    const otherInstId = new mongoose.Types.ObjectId();
    const appId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const otherStudentId = new mongoose.Types.ObjectId();
    const stageId = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();

    tbl_application.findById = async () => ({
      _id: appId,
      student_id: studentId,
      institute_id: instId,
      current_round: 2,
      round_status: "in_progress",
      canonical_status: "INTERVIEW",
      final_result: "pending",
    });
    tbl_exam.findById = async () => ({ _id: stageId, institute_id: instId });
    tbl_round_history_event.find = async () => [
      {
        _id: "e1",
        stage_id: stageId,
        round_type: "TECHNICAL_INTERVIEW",
        event_type: "CANDIDATE_ADVANCED",
        event_status: "ADVANCED",
        title: "=SUM(1,2) Advanced to HR",
        summary: "Passed Technical",
        event_timestamp: new Date("2026-12-02T12:00:00Z"),
        visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE,
      },
    ];

    // Student cannot read another student's history
    await assert.rejects(
      () =>
        getApplicationRoundHistory(
          appId,
          {},
          { userId: otherStudentId, role: "Student", instituteId: instId },
        ),
      /Access denied/,
    );

    // Cross-tenant manager blocked
    await assert.rejects(
      () =>
        getStageRoundHistory(
          stageId,
          {},
          { userId: tpoId, role: "TPO", instituteId: otherInstId },
        ),
      /Cross-tenant|Access denied|mismatch|permission|institute/i,
    );

    // Own student gets paginated timeline + authoritative summary
    const studentRes = await getApplicationRoundHistory(
      appId,
      { page: 1, limit: 10 },
      { userId: studentId, role: "Student", instituteId: instId },
    );
    assert.equal(studentRes.events.length, 1);
    assert.equal(studentRes.current_summary.current_round, 2);

    // CSV export neutralizes formula injection
    const csvRes = await exportApplicationRoundHistoryCsv(
      appId,
      {},
      { userId: tpoId, role: "TPO", instituteId: instId },
    );
    assert.ok(csvRes.csv.includes("'=SUM(1,2) Advanced to HR"));
  });
});
