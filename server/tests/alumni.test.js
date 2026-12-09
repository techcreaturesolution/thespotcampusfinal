import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  getAlumniAnalytics,
  registerAlumni,
  requestMentorship,
  reviewJobReferral,
  searchAlumniDirectory,
  submitJobReferral,
  verifyAlumniProfile,
} from "../src/modules/alumni/alumni.service.js";
import { tbl_alumni_mentorship, tbl_alumni_profile, tbl_alumni_referral } from "../src/modules/alumni/alumni.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    sort() { return c; },
    limit() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return c;
}

async function withMocks(mocks, fn) {
  const saved = [];
  for (const [obj, key, impl] of mocks) {
    saved.push([obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
    obj[key] = impl;
  }
  try {
    return await fn();
  } finally {
    for (const [obj, key, desc] of saved.reverse()) {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete obj[key];
    }
  }
}

describe("S15-02 Alumni Management", () => {
  it("enforces RBAC and cross-institution isolation on verification, mentorship, and referrals", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const stuA = { userId: new mongoose.Types.ObjectId(), role: "Student", instituteId: instA };
    const tpoB = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instB };
    const alumniId = new mongoose.Types.ObjectId();

    await assert.rejects(() => verifyAlumniProfile(alumniId, { status: "VERIFIED" }, stuA), (e) => e.statusCode === 403);
    await assert.rejects(() => getAlumniAnalytics(stuA), (e) => e.statusCode === 403);

    await withMocks(
      [[tbl_alumni_profile, "findById", () => makeChain({ _id: alumniId, institute_id: instA, verification_status: "PENDING_VERIFICATION" })]],
      async () => {
        await assert.rejects(() => verifyAlumniProfile(alumniId, { status: "VERIFIED" }, tpoB), (e) => e.statusCode === 403);
      },
    );
  });

  it("registers alumni (never auto-verified), verifies, searches directory with privacy, requests mentorship, and reviews referrals", async () => {
    const instId = new mongoose.Types.ObjectId();
    const tpo = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };
    const stu = { userId: new mongoose.Types.ObjectId(), role: "Student", instituteId: instId };
    const alumniId = new mongoose.Types.ObjectId();
    const refId = new mongoose.Types.ObjectId();

    const alumniDoc = {
      _id: alumniId,
      user_id: stu.userId,
      institute_id: instId,
      full_name: "Ananya Sharma",
      graduation_year: 2023,
      professional_email: "ananya@corp.com",
      hide_contact_details: true,
      is_mentor: true,
      verification_status: "PENDING_VERIFICATION",
      verification_history: [],
      async save() {
        return this;
      },
    };

    const refDoc = {
      _id: refId,
      alumni_id: alumniId,
      institute_id: instId,
      status: "PENDING_TPO_REVIEW",
      async save() {
        return this;
      },
    };

    await withMocks(
      [
        [tbl_alumni_profile, "findOne", () => makeChain(null)],
        [tbl_alumni_profile, "create", async (doc) => ({ _id: alumniId, ...doc })],
        [tbl_alumni_profile, "findById", () => makeChain(alumniDoc)],
        [tbl_alumni_profile, "find", () => makeChain([{ ...alumniDoc, verification_status: "VERIFIED" }])],
        [tbl_alumni_mentorship, "create", async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc })],
        [tbl_alumni_referral, "create", async (doc) => ({ _id: refId, ...doc })],
        [tbl_alumni_referral, "findById", () => makeChain(refDoc)],
        [tbl_alumni_referral, "find", () => makeChain([refDoc])],
      ],
      async () => {
        const reg = await registerAlumni({ full_name: "Ananya Sharma", graduation_year: 2023 }, stu);
        assert.equal(reg.profile.verification_status, "PENDING_VERIFICATION");

        const ver = await verifyAlumniProfile(alumniId, { status: "VERIFIED", remarks: "Confirmed" }, tpo);
        assert.equal(ver.profile.verification_status, "VERIFIED");

        const dir = await searchAlumniDirectory({}, stu);
        assert.equal(dir.alumni.length, 1);
        assert.equal(dir.alumni[0].professional_email, undefined); // Privacy respected

        const ment = await requestMentorship(alumniId, { topic: "Backend" }, stu);
        assert.equal(ment.mentorship.status, "REQUESTED");

        const rev = await reviewJobReferral(refId, "APPROVED", tpo);
        assert.equal(rev.referral.status, "APPROVED");

        const analytics = await getAlumniAnalytics(tpo);
        assert.equal(analytics.verified_alumni, 1);
      },
    );
  });
});
