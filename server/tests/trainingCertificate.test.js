import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_training_certificate, {
  CERTIFICATE_STATUSES,
  CERTIFICATE_TYPES,
  tbl_certificate_rule,
  tbl_certificate_template,
} from "../src/modules/certificate/certificate.model.js";
import {
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
} from "../src/modules/training/training.model.js";
import tbl_assignment, { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  approveCertificate,
  bulkGenerateCertificates,
  createCertificateTemplate,
  downloadCertificatePdf,
  evaluateStudentCertificateEligibility,
  generateCertificate,
  issueCertificate,
  reissueCertificate,
  revokeCertificate,
  verifyCertificatePublic,
} from "../src/modules/certificate/certificate.service.js";

function makeChain(result) {
  const c = {
    populate() { return c; },
    sort() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) { return Promise.resolve(result).then(onFulfilled, onRejected); },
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

describe("S12-08 Training Certificate Generation & Verification", () => {
  const instA = new mongoose.Types.ObjectId();
  const coordA = new mongoose.Types.ObjectId();
  const progA = new mongoose.Types.ObjectId();
  const batchA = new mongoose.Types.ObjectId();
  const studentOk = new mongoose.Types.ObjectId();
  const studentLowAtt = new mongoose.Types.ObjectId();

  it("validates template placeholders and evaluates real attendance, assignment, and assessment eligibility", async () => {
    await withMocks(
      [[tbl_certificate_template, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })]],
      async () => {
        await assert.rejects(
          () =>
            createCertificateTemplate(
              { name: "Bad Tpl", html_template: "<p>{{unknown_field}}</p>" },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );
        const tpl = await createCertificateTemplate(
          { name: "Completion Tpl", html_template: "<p>{{student_name}} - {{program_name}}</p>" },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(tpl.certificate_type, CERTIFICATE_TYPES.COMPLETION);
      },
    );

    const assignId = new mongoose.Types.ObjectId();
    const examId = new mongoose.Types.ObjectId();

    await withMocks(
      [
        [
          tbl_certificate_rule,
          "findOne",
          () =>
            makeChain({
              min_attendance_percentage: 75,
              require_mandatory_assignments: true,
              require_mandatory_assessments: true,
              min_assessment_score_percentage: 50,
              require_manual_approval: true,
            }),
        ],
        [tbl_training_enrollment, "findOne", () => makeChain({ status: "ENROLLED" })],
        [
          tbl_training_attendance,
          "find",
          (q) =>
            String(q.student_id) === String(studentOk)
              ? makeChain([{ status: "PRESENT" }, { status: "PRESENT" }, { status: "PRESENT" }, { status: "ABSENT" }])
              : makeChain([{ status: "PRESENT" }, { status: "ABSENT" }, { status: "ABSENT" }, { status: "ABSENT" }]),
        ],
        [tbl_assignment, "find", () => makeChain([{ _id: assignId }])],
        [tbl_assignment_submission, "find", () => makeChain([{ assignment_id: assignId, status: "EVALUATED" }])],
        [tbl_exam, "find", () => makeChain([{ _id: examId }])],
        [tbl_paper, "find", () => makeChain([{ exam_id: String(examId), percentage: 82, evaluation_status: "evaluated" }])],
      ],
      async () => {
        const resOk = await evaluateStudentCertificateEligibility({
          studentId: studentOk,
          programId: progA,
          batchId: batchA,
          instituteId: instA,
        });
        assert.equal(resOk.eligible, true);
        assert.equal(resOk.metrics.attendance_percentage, 75);
        assert.equal(resOk.metrics.assessment_percentage, 82);

        const resFail = await evaluateStudentCertificateEligibility({
          studentId: studentLowAtt,
          programId: progA,
          batchId: batchA,
          instituteId: instA,
        });
        assert.equal(resFail.eligible, false);
        assert.ok(resFail.reasons[0].includes("Attendance 25%"));
      },
    );
  });

  it("handles generation, bulk generation, duplicate guard, approval, issuance, PDF download, reissue, revocation, and public verification", async () => {
    const certs = [];
    const notifs = [];
    const audits = [];
    const assignId = new mongoose.Types.ObjectId();
    const examId = new mongoose.Types.ObjectId();

    await withMocks(
      [
        [tbl_training_program, "findById", () => makeChain({ _id: progA, institute_id: instA, title: "MERN Bootcamp", duration_label: "8 Weeks", is_deleted: false })],
        [tbl_training_batch, "findById", () => makeChain({ _id: batchA, program_id: progA, institute_id: instA, batch_name: "Batch A", batch_code: "BA", is_deleted: false })],
        [tbl_certificate_template, "findById", () => makeChain(null)],
        [tbl_certificate_rule, "findOne", () => makeChain({ min_attendance_percentage: 75, require_manual_approval: true })],
        [tbl_training_enrollment, "findOne", () => makeChain({ status: "ENROLLED" })],
        [
          tbl_training_attendance,
          "find",
          (q) =>
            String(q.student_id) === String(studentOk)
              ? makeChain([{ status: "PRESENT" }])
              : makeChain([{ status: "ABSENT" }]),
        ],
        [tbl_assignment, "find", () => makeChain([{ _id: assignId }])],
        [tbl_assignment_submission, "find", () => makeChain([{ assignment_id: assignId, status: "SUBMITTED" }])],
        [tbl_exam, "find", () => makeChain([{ _id: examId }])],
        [tbl_paper, "find", () => makeChain([{ exam_id: String(examId), percentage: 90, evaluation_status: "evaluated" }])],
        [
          tbl_training_certificate,
          "findOne",
          (q) => {
            if (q.$or) {
              return makeChain(
                certs.find((c) => q.$or.some((cond) => c.certificate_id === cond.certificate_id || c.verification_token === cond.verification_token)) || null,
              );
            }
            return makeChain(
              certs.find(
                (c) =>
                  String(c.student_id) === String(q.student_id) &&
                  c.certificate_status !== CERTIFICATE_STATUSES.ARCHIVED &&
                  c.certificate_status !== CERTIFICATE_STATUSES.REVOKED,
              ) || null,
            );
          },
        ],
        [tbl_training_certificate, "findById", (id) => makeChain(certs.find((c) => String(c._id) === String(id)) || null)],
        [
          tbl_training_certificate,
          "create",
          async (d) => { const doc = { _id: new mongoose.Types.ObjectId(), ...d, save: async () => {} }; certs.push(doc); return doc; },
        ],
        [tbl_notification, "create", async (n) => { notifs.push(n); return n; }],
        [tbl_audit_log, "create", async (a) => { audits.push(a); return a; }],
      ],
      async () => {
        // Bulk generate: studentOk succeeds, studentLowAtt fails
        const bulk1 = await bulkGenerateCertificates(
          { training_program_id: progA, training_batch_id: batchA, student_ids: [studentOk, studentLowAtt] },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(bulk1.generated.length, 1);
        assert.equal(bulk1.failed.length, 1);

        const cert = bulk1.generated[0];
        assert.equal(cert.certificate_status, CERTIFICATE_STATUSES.PENDING_APPROVAL);

        // Duplicate generation blocked
        await assert.rejects(
          () =>
            generateCertificate(
              { training_program_id: progA, training_batch_id: batchA, student_id: studentOk },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 409,
        );

        // Student cannot download before ISSUED
        await assert.rejects(
          () => downloadCertificatePdf(cert._id, { userId: studentOk, role: "Student" }, async () => Buffer.from("PDF")),
          (err) => err.statusCode === 403,
        );

        // Approve & Issue
        await approveCertificate(cert._id, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(cert.certificate_status, CERTIFICATE_STATUSES.GENERATED);

        await issueCertificate(cert._id, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(cert.certificate_status, CERTIFICATE_STATUSES.ISSUED);

        // Student downloads own PDF; another student blocked
        const dl = await downloadCertificatePdf(cert._id, { userId: studentOk, role: "Student" }, async () => Buffer.from("%PDF-1.4"));
        assert.ok(dl.pdfBuffer.toString().includes("%PDF"));

        await assert.rejects(
          () => downloadCertificatePdf(cert._id, { userId: studentLowAtt, role: "Student" }, async () => Buffer.from("PDF")),
          (err) => err.statusCode === 403,
        );

        // Public verification -> VALID without PII
        const verValid = await verifyCertificatePublic(cert.certificate_id);
        assert.equal(verValid.valid, true);
        assert.equal(verValid.status, "VALID");
        assert.equal(verValid.eligibility_snapshot, undefined);

        // Reissue creates linked certificate
        const reissued = await reissueCertificate(cert._id, "Name spelling correction", { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(cert.certificate_status, CERTIFICATE_STATUSES.ARCHIVED);
        assert.equal(reissued.certificate_status, CERTIFICATE_STATUSES.ISSUED);
        assert.notEqual(reissued.certificate_id, cert.certificate_id);

        // Revoke requires mandatory reason
        await assert.rejects(
          () => revokeCertificate(reissued._id, "", { userId: coordA, role: "TPO", instituteId: instA }),
          (err) => err.statusCode === 400,
        );
        await revokeCertificate(reissued._id, "Academic misconduct", { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(reissued.certificate_status, CERTIFICATE_STATUSES.REVOKED);

        // Public verification reflects REVOKED & INVALID
        const verRevoked = await verifyCertificatePublic(reissued.certificate_id);
        assert.equal(verRevoked.valid, false);
        assert.equal(verRevoked.status, "REVOKED");

        const verInvalid = await verifyCertificatePublic("TSC-CERT-UNKNOWN");
        assert.equal(verInvalid.valid, false);
        assert.equal(verInvalid.status, "INVALID");
        assert.ok(audits.length >= 4);
      },
    );
  });
});
