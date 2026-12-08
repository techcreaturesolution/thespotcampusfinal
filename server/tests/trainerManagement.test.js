import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_training_program, {
  tbl_trainer_profile,
  tbl_training_session,
  tbl_training_trainer_assignment,
} from "../src/modules/training/training.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  addTrainerQualification,
  assignTrainerToProgram,
  createTrainerProfile,
  getMyTrainerDashboard,
  getTrainerProfileById,
  getTrainerWorkload,
  searchTrainersWithMatch,
  updateTrainerAvailability,
  updateTrainerStatus,
  upsertTrainerSkills,
  verifyTrainerQualification,
} from "../src/modules/training/training.service.js";

function withMocks(patches, fn) {
  const originals = [];
  for (const [obj, key, val] of patches) {
    originals.push([obj, key, obj[key]]);
    obj[key] = val;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [obj, key, val] of originals) {
        obj[key] = val;
      }
    });
}

function makeChain(result) {
  return {
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    populate() { return this; },
    lean() { return Promise.resolve(result); },
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
}

describe("S12-02 Trainer Management", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoA = new mongoose.Types.ObjectId();
  const facultyUser = new mongoose.Types.ObjectId();
  const trainerId = new mongoose.Types.ObjectId();
  const progId = new mongoose.Types.ObjectId();

  it("links internal faculty without duplicate profiles and strips internal_notes for non-coordinators", async () => {
    const profileDoc = {
      _id: trainerId,
      user_id: facultyUser,
      institute_id: instA,
      trainer_type: "Internal Faculty",
      name: "Dr. Sharma",
      email: "sharma@inst.edu",
      internal_notes: "Confidential coordinator note",
      status: "ACTIVE",
      verification_status: "VERIFIED",
      skills: [],
      qualifications: [],
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_trainer_profile, "findOne", () => makeChain(null)],
        [tbl_trainer_profile, "create", async (d) => ({ _id: trainerId, ...d })],
      ],
      async () => {
        const res = await createTrainerProfile(
          {
            user_id: facultyUser,
            name: "Dr. Sharma",
            email: "sharma@inst.edu",
            trainer_type: "Internal Faculty",
            internal_notes: "Confidential coordinator note",
          },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(res.trainer.verification_status, "VERIFIED");
        assert.equal(res.trainer.internal_notes, "Confidential coordinator note");
      }
    );

    // Duplicate email/user_id blocked + internal_notes stripped for trainer self-view
    await withMocks(
      [
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_trainer_profile, "findOne", () => makeChain(profileDoc)],
      ],
      async () => {
        await assert.rejects(
          () =>
            createTrainerProfile(
              { name: "Dup", email: "sharma@inst.edu" },
              { userId: tpoA, role: "TPO" }
            ),
          (err) => err.statusCode === 409
        );

        const selfView = await getTrainerProfileById(trainerId, {
          userId: facultyUser,
          role: "Faculty",
          instituteId: instA,
        });
        assert.equal("internal_notes" in selfView.trainer, false);
      }
    );
  });

  it("manages qualifications, verification, skills, availability, and blocks inactive trainer assignments", async () => {
    const qualId = new mongoose.Types.ObjectId();
    const trainerDoc = {
      _id: trainerId,
      user_id: facultyUser,
      institute_id: instA,
      name: "Prof. Verma",
      email: "verma@inst.edu",
      trainer_type: "External Trainer",
      status: "ACTIVE",
      verification_status: "PENDING",
      skills: [],
      qualifications: [
        { _id: qualId, title: "AWS Solutions Architect", verification_status: "Pending Verification" },
      ],
      availability: {},
      save: async () => {},
    };

    const progDoc = {
      _id: progId,
      institute_id: instA,
      title: "Cloud Bootcamp",
      category: "Programming",
      assigned_trainer_ids: [],
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_trainer_profile, "findOne", () => makeChain(trainerDoc)],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_trainer_assignment, "findOne", () => makeChain(null)],
        [tbl_training_trainer_assignment, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
      ],
      async () => {
        await addTrainerQualification(trainerId, { title: "GCP Architect" }, { userId: tpoA, role: "TPO" });
        assert.equal(trainerDoc.qualifications.length, 2);

        const ver = await verifyTrainerQualification(
          trainerId,
          qualId,
          { verification_status: "Verified" },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(ver.qualification.verification_status, "Verified");

        await upsertTrainerSkills(
          trainerId,
          { skills: [{ skill_name: "Java", category: "Technical", proficiency_level: "Expert" }] },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(trainerDoc.skills[0].skill_name, "Java");

        await updateTrainerAvailability(
          trainerId,
          { preferred_mode: "Online", notes: "Weekdays 5-7 PM" },
          { userId: facultyUser, role: "Faculty", instituteId: instA }
        );
        assert.equal(trainerDoc.availability.preferred_mode, "Online");

        // Deactivated trainer cannot be assigned
        await updateTrainerStatus(trainerId, { status: "INACTIVE" }, { userId: tpoA, role: "TPO" });
        await assert.rejects(
          () => assignTrainerToProgram(progId, { trainer_id: trainerId }, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 400
        );

        // Reactivate & assign with skill mismatch warning
        await updateTrainerStatus(trainerId, { status: "ACTIVE" }, { userId: tpoA, role: "TPO" });
        const assigned = await assignTrainerToProgram(
          progId,
          { trainer_id: trainerId, override_reason: "Approved" },
          { userId: tpoA, role: "TPO" }
        );
        assert.ok(assigned.expertise_warning);
      }
    );
  });

  it("computes workload using actual session status and enforces cross-institute isolation", async () => {
    const trainerDoc = {
      _id: trainerId,
      user_id: facultyUser,
      institute_id: instB,
      name: "Other Inst Trainer",
      email: "other@instb.edu",
      status: "ACTIVE",
      verification_status: "PENDING",
      skills: [{ skill_name: "DSA", category: "Algorithms" }],
    };

    await withMocks(
      [
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_trainer_profile, "findOne", () => makeChain(trainerDoc)],
        [tbl_trainer_profile, "find", () => makeChain([trainerDoc])],
        [tbl_training_trainer_assignment, "find", () => makeChain([{ program_id: progId, is_active: true }])],
        [
          tbl_training_session,
          "find",
          () =>
            makeChain([
              { status: "SCHEDULED", duration_minutes: 90 },
              { status: "COMPLETED", duration_minutes: 60 },
            ]),
        ],
        [tbl_training_program, "find", () => makeChain([{ _id: progId, title: "DSA" }])],
      ],
      async () => {
        // Cross-institute profile view blocked
        await assert.rejects(
          () => getTrainerProfileById(trainerId, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 403
        );

        const wl = await getTrainerWorkload(trainerId, { userId: tpoA, role: "TPO" });
        assert.equal(wl.upcoming_sessions_count, 1);
        assert.equal(wl.completed_sessions_count, 1);
        assert.equal(wl.scheduled_hours, 1.5);

        const searchRes = await searchTrainersWithMatch({ skill: "DSA" }, { userId: tpoA, role: "TPO" });
        assert.equal(searchRes.trainers[0].is_verified_qualified, false);

        const myDash = await getMyTrainerDashboard({
          userId: facultyUser,
          role: "Faculty",
          instituteId: instB,
        });
        assert.equal(myDash.assigned_programs.length, 1);
      }
    );
  });
});
