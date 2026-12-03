import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_offer_letter, {
  tbl_offer_letter_template,
} from "../src/modules/offer/offerLetter.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import tbl_round_history_event from "../src/modules/interview/roundHistoryEvent.model.js";
import {
  approveOfferLetter,
  downloadOfferLetter,
  generateOfferLetter,
  getOfferLetter,
  getOfferLetterVersions,
  issueOfferLetter,
  previewOfferLetter,
  renderOfferLetterHtml,
  respondToOfferLetter,
  submitOfferLetterForApproval,
  withdrawOrCancelOfferLetter,
} from "../src/modules/offer/offerLetter.service.js";
import { OFFER_LETTER_STATUS, OFFER_STATUS } from "../src/utils/constants.js";

const origOfferFindById = tbl_offer.findById;
const origLetterFindOne = tbl_offer_letter.findOne;
const origLetterFindById = tbl_offer_letter.findById;
const origLetterFind = tbl_offer_letter.find;
const origLetterCreate = tbl_offer_letter.create;
const origTplFindOne = tbl_offer_letter_template.findOne;
const origTpoFindById = tbl_tpo.findById;
const origAuditCreate = tbl_audit_log.create;
const origNotifFindOneAndUpdate = Notification.findOneAndUpdate;
const origHistFindOne = tbl_round_history_event.findOne;
const origHistCreate = tbl_round_history_event.create;

afterEach(() => {
  tbl_offer.findById = origOfferFindById;
  tbl_offer_letter.findOne = origLetterFindOne;
  tbl_offer_letter.findById = origLetterFindById;
  tbl_offer_letter.find = origLetterFind;
  tbl_offer_letter.create = origLetterCreate;
  tbl_offer_letter_template.findOne = origTplFindOne;
  tbl_tpo.findById = origTpoFindById;
  tbl_audit_log.create = origAuditCreate;
  Notification.findOneAndUpdate = origNotifFindOneAndUpdate;
  tbl_round_history_event.findOne = origHistFindOne;
  tbl_round_history_event.create = origHistCreate;
});

describe("S8-03 Offer Letter Management, Versioning, Security & Acceptance", () => {
  it("renders authoritative template HTML with XSS escaping and S8-02 package table", () => {
    const html = renderOfferLetterHtml({
      offer: {
        offer_number: "OFF-2026-000001",
        job_title: "SDE <script>alert(1)</script>",
        joining_location: "Pune",
        currency: "INR",
        offer_snapshot: { candidate_name: "Ananya", company_name: "Acme & Co" },
        package_breakdown: {
          currency: "INR",
          fixed_ctc: 800000,
          variable_ctc: 200000,
          total_ctc: 1000000,
          components: [
            { name: "Basic", component_type: "FIXED", frequency: "ANNUAL", annualized_amount: 500000, order: 1 },
            { name: "Bonus", component_type: "VARIABLE", frequency: "ANNUAL", annualized_amount: 200000, order: 2 },
          ],
        },
      },
    });

    assert.ok(html.includes("Acme &amp; Co"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!html.includes("<script>alert(1)</script>"));
    assert.ok(html.includes("10,00,000.00"));
  });

  it("executes preview -> generate -> submit -> approve -> idempotent issue -> versioned correction -> student view/accept & security", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const offerId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const otherStudentId = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();
    const tpoActor = { userId: String(tpoId), role: "TPO", instituteId: String(instA) };

    const offerDoc = {
      _id: offerId,
      institute_id: instA,
      company_id: new mongoose.Types.ObjectId(),
      job_id: new mongoose.Types.ObjectId(),
      application_id: new mongoose.Types.ObjectId(),
      student_id: studentId,
      offer_number: "OFF-2026-000009",
      job_title: "Platform Engineer",
      currency: "INR",
      ctc: 1200000,
      fixed_compensation: 1000000,
      variable_compensation: 200000,
      status: OFFER_STATUS.DRAFT,
      offer_snapshot: { candidate_name: "Rohan", company_name: "CloudNine" },
      package_breakdown: {
        currency: "INR",
        fixed_ctc: 1000000,
        variable_ctc: 200000,
        total_ctc: 1200000,
        components: [
          { name: "Base", component_type: "FIXED", frequency: "ANNUAL", annualized_amount: 1000000, order: 1 },
        ],
      },
      async save() {
        return this;
      },
    };

    const storedLetters = [];
    const notifications = [];
    const historyEvents = [];

    tbl_offer.findById = async () => offerDoc;
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });
    tbl_offer_letter_template.findOne = () => ({ sort: async () => null });
    tbl_audit_log.create = async (doc) => doc;
    Notification.findOneAndUpdate = async (filter, update) => {
      notifications.push({ filter, update });
      return update.$setOnInsert || {};
    };
    tbl_round_history_event.findOne = async () => null;
    tbl_round_history_event.create = async (doc) => {
      historyEvents.push(doc);
      return doc;
    };

    tbl_offer_letter.findOne = async (q) => {
      if (q.idempotency_key) {
        return storedLetters.find((l) => l.idempotency_key === q.idempotency_key) || null;
      }
      if (q.is_current) {
        return storedLetters.find((l) => String(l.offer_id) === String(q.offer_id) && l.is_current) || null;
      }
      return null;
    };
    tbl_offer_letter.findById = async (id) =>
      storedLetters.find((l) => String(l._id) === String(id)) || null;
    tbl_offer_letter.find = async () => storedLetters;
    tbl_offer_letter.create = async (doc) => {
      const saved = {
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        async save() {
          return this;
        },
      };
      storedLetters.push(saved);
      return saved;
    };

    // 1. Preview uses authoritative offer data
    const preview = await previewOfferLetter(offerId, {}, tpoActor);
    assert.ok(preview.rendered_html.includes("CloudNine"));

    // 2. Generate v1 -> Submit -> Approve
    const v1 = await generateOfferLetter(offerId, {}, tpoActor);
    assert.equal(v1.version, 1);
    assert.equal(v1.status, OFFER_LETTER_STATUS.GENERATED);
    assert.ok(v1.storage_key.startsWith("private/offers/"));

    // Student blocked from viewing unissued GENERATED letter (403)
    await assert.rejects(
      () => getOfferLetter(offerId, { userId: String(studentId), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await submitOfferLetterForApproval(offerId, {}, tpoActor);
    assert.equal(v1.status, OFFER_LETTER_STATUS.PENDING_APPROVAL);

    // Cannot issue while PENDING_APPROVAL
    await assert.rejects(
      () => issueOfferLetter(offerId, {}, tpoActor),
      (err) => err.statusCode === 409,
    );

    await approveOfferLetter(offerId, { comment: "Approved" }, tpoActor);
    assert.equal(v1.status, OFFER_LETTER_STATUS.APPROVED);

    // 3. Issue v1 (idempotent + notifies student + records round history)
    const issued = await issueOfferLetter(offerId, { idempotency_key: "issue-v1" }, tpoActor);
    assert.equal(issued.idempotent_replay, false);
    assert.equal(issued.letter.status, OFFER_LETTER_STATUS.ISSUED);
    assert.equal(offerDoc.status, OFFER_STATUS.SENT);
    assert.equal(notifications.length, 1);
    assert.equal(historyEvents.length, 1);

    const issuedReplay = await issueOfferLetter(offerId, { idempotency_key: "issue-v1" }, tpoActor);
    assert.equal(issuedReplay.idempotent_replay, true);
    assert.equal(notifications.length, 1);

    // 4. Student views own issued letter (ISSUED -> VIEWED) & downloads; other student & cross-institute blocked
    const studentView = await getOfferLetter(offerId, {
      userId: String(studentId),
      role: "Student",
    });
    assert.equal(studentView.status, OFFER_LETTER_STATUS.VIEWED);

    await assert.rejects(
      () => getOfferLetter(offerId, { userId: String(otherStudentId), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => downloadOfferLetter(v1._id, { userId: String(otherStudentId), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    tbl_tpo.findById = async () => ({ _id: new mongoose.Types.ObjectId(), institute_id: instB });
    await assert.rejects(
      () =>
        downloadOfferLetter(v1._id, {
          userId: String(new mongoose.Types.ObjectId()),
          role: "TPO",
          instituteId: String(instB),
        }),
      (err) => err.statusCode === 403,
    );
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });

    // 5. Silent overwrite of issued letter blocked; regeneration with correction_reason creates v2
    await assert.rejects(
      () => generateOfferLetter(offerId, {}, tpoActor),
      (err) => err.statusCode === 409 && err.code === "CORRECTION_REASON_REQUIRED",
    );

    const v2 = await generateOfferLetter(
      offerId,
      { correction_reason: "Updated joining location to Hyderabad" },
      tpoActor,
    );
    assert.equal(v2.version, 2);
    assert.equal(v1.is_current, false);
    const versions = await getOfferLetterVersions(offerId, tpoActor);
    assert.equal(versions.length, 2);

    // Issue v2 and Student accepts -> updates authoritative offer & letter
    await issueOfferLetter(offerId, {}, tpoActor);
    const accepted = await respondToOfferLetter(
      offerId,
      { decision: "ACCEPT" },
      { userId: String(studentId), role: "Student" },
    );
    assert.equal(accepted.letter.status, OFFER_LETTER_STATUS.ACCEPTED);
    assert.equal(accepted.offer.status, OFFER_STATUS.ACCEPTED);

    // 6. Withdraw preserves historical letters without deleting
    const withdrawn = await withdrawOrCancelOfferLetter(
      offerId,
      { action: "CANCEL", reason: "Role cancelled by business" },
      tpoActor,
    );
    assert.equal(withdrawn.offer.status, OFFER_STATUS.CANCELLED);
    assert.equal(storedLetters.length, 2);
  });
});
