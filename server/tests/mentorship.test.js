import assert from "node:assert/strict";
import test from "node:test";
import {
  getSessionDetails,
  registerMentor,
  resolveInstituteScope,
  updateMentorshipRequestStatus,
} from "../src/modules/mentorship/mentorship.service.js";
import { tbl_alumni_mentorship, tbl_alumni_profile } from "../src/modules/alumni/alumni.model.js";
import { tbl_mentorship_session } from "../src/modules/mentorship/mentorship.model.js";

test("resolveInstituteScope throws 403 when institute context is missing", () => {
  assert.throws(() => resolveInstituteScope({ _id: "u1" }), /missing institution context/i);
});

test("registerMentor rejects unverified alumni", async () => {
  const origFindOne = tbl_alumni_profile.findOne;
  tbl_alumni_profile.findOne = async () => ({
    _id: "a1",
    user_id: "u1",
    institute_id: "inst1",
    verification_status: "PENDING_VERIFICATION",
  });
  try {
    await assert.rejects(
      () => registerMentor({ user: { _id: "u1", institute_id: "inst1" }, payload: {} }),
      /Only verified alumni can register as mentors/i,
    );
  } finally {
    tbl_alumni_profile.findOne = origFindOne;
  }
});

test("updateMentorshipRequestStatus rejects invalid transitions", async () => {
  const origFindOne = tbl_alumni_mentorship.findOne;
  tbl_alumni_mentorship.findOne = async () => ({
    _id: "req1",
    institute_id: "inst1",
    status: "COMPLETED",
    save: async () => {},
  });
  try {
    await assert.rejects(
      () => updateMentorshipRequestStatus({ user: { institute_id: "inst1" }, requestId: "req1", nextStatus: "ACTIVE" }),
      /Invalid status transition/i,
    );
  } finally {
    tbl_alumni_mentorship.findOne = origFindOne;
  }
});

test("getSessionDetails hides confidential_mentor_notes from Student when share_mentor_notes is false", async () => {
  const origFindOne = tbl_mentorship_session.findOne;
  tbl_mentorship_session.findOne = () => ({
    lean: async () => ({
      _id: "s1",
      institute_id: "inst1",
      agenda: "Mock Interview",
      share_mentor_notes: false,
      confidential_mentor_notes: "Private observation",
    }),
  });
  try {
    const session = await getSessionDetails({ user: { role: "Student", institute_id: "inst1" }, sessionId: "s1" });
    assert.equal(session.agenda, "Mock Interview");
    assert.equal(session.confidential_mentor_notes, undefined);
  } finally {
    tbl_mentorship_session.findOne = origFindOne;
  }
});
