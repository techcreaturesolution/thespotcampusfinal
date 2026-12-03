import crypto from "node:crypto";
import tbl_offer from "./offer.model.js";
import tbl_offer_letter, { tbl_offer_letter_template } from "./offerLetter.model.js";
import { authorizeOfferActor } from "./offer.service.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { generatePdfFromHtml } from "../../utils/pdfGenerator.js";
import { recordRoundHistoryEvent } from "../interview/roundHistory.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  OFFER_APPROVAL_STATUS,
  OFFER_LETTER_STATUS,
  OFFER_STATUS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const STUDENT_VISIBLE_LETTER_STATUSES = new Set([
  OFFER_LETTER_STATUS.ISSUED,
  OFFER_LETTER_STATUS.VIEWED,
  OFFER_LETTER_STATUS.ACCEPTED,
  OFFER_LETTER_STATUS.DECLINED,
  OFFER_LETTER_STATUS.EXPIRED,
  OFFER_LETTER_STATUS.WITHDRAWN,
  OFFER_LETTER_STATUS.CANCELLED,
]);

const DEFAULT_OFFER_LETTER_HTML = `
<div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 780px; margin: 0 auto; padding: 32px;">
  <h1 style="margin: 0 0 4px;">{{company_name}}</h1>
  <p style="margin: 0 0 24px; color: #64748b; font-size: 12px;">Offer Reference: {{offer_number}} | Date: {{offer_date}}</p>
  <p>Dear <strong>{{student_name}}</strong>,</p>
  <p>We are pleased to offer you the position of <strong>{{job_title}}</strong> at <strong>{{company_name}}</strong> (Location: {{work_location}}).</p>
  <p><strong>Expected Joining Date:</strong> {{joining_date}}</p>
  <h3>Compensation Summary</h3>
  <p>Fixed CTC: {{fixed_ctc}} | Variable CTC: {{variable_ctc}} | <strong>Total CTC: {{total_ctc}}</strong></p>
  {{package_breakdown}}
  <p style="margin-top: 28px;">Sincerely,<br/>Authorized Signatory, {{company_name}}</p>
</div>
`.trim();

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMoney(currency, amount) {
  return `${escapeHtml(currency || "INR")} ${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildPackageBreakdownHtml(offer = {}) {
  const pkg = offer.package_breakdown;
  const currency = pkg?.currency || offer.currency || "INR";
  const components = Array.isArray(pkg?.components) ? pkg.components : [];
  if (components.length === 0) {
    return `<p style="font-size:13px;color:#475569;">Total CTC: ${formatMoney(currency, offer.ctc || 0)}</p>`;
  }

  const rows = [...components]
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
    .map(
      (c) => `
      <tr>
        <td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(c.name)}</td>
        <td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(c.component_type)}</td>
        <td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(c.frequency)}</td>
        <td style="padding:6px 10px;border:1px solid #e2e8f0;text-align:right;">${formatMoney(currency, c.annualized_amount ?? c.amount)}</td>
      </tr>`,
    )
    .join("");

  return `
  <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px;">
    <thead>
      <tr style="background:#f8fafc;">
        <th style="padding:6px 10px;border:1px solid #e2e8f0;text-align:left;">Component</th>
        <th style="padding:6px 10px;border:1px solid #e2e8f0;text-align:left;">Type</th>
        <th style="padding:6px 10px;border:1px solid #e2e8f0;text-align:left;">Frequency</th>
        <th style="padding:6px 10px;border:1px solid #e2e8f0;text-align:right;">Annualized</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
}

export function renderOfferLetterHtml({ offer, templateHtml }) {
  const snap = offer.offer_snapshot || {};
  const pkg = offer.package_breakdown || {};
  const currency = pkg.currency || offer.currency || "INR";
  const fixedCtc = pkg.fixed_ctc ?? offer.fixed_compensation ?? 0;
  const variableCtc = pkg.variable_ctc ?? offer.variable_compensation ?? 0;
  const totalCtc = pkg.total_ctc ?? offer.ctc ?? 0;

  const replacements = {
    "{{student_name}}": escapeHtml(snap.candidate_name || "Candidate"),
    "{{company_name}}": escapeHtml(snap.company_name || "Company"),
    "{{job_title}}": escapeHtml(offer.job_title || snap.job_title || "Role"),
    "{{offer_number}}": escapeHtml(offer.offer_number || ""),
    "{{offer_date}}": escapeHtml(new Date().toISOString().slice(0, 10)),
    "{{joining_date}}": escapeHtml(
      offer.joining_date ? new Date(offer.joining_date).toISOString().slice(0, 10) : "TBD",
    ),
    "{{work_location}}": escapeHtml(offer.joining_location || offer.location || "TBD"),
    "{{fixed_ctc}}": formatMoney(currency, fixedCtc),
    "{{variable_ctc}}": formatMoney(currency, variableCtc),
    "{{total_ctc}}": formatMoney(currency, totalCtc),
    "{{package_breakdown}}": buildPackageBreakdownHtml(offer),
  };

  let html = String(templateHtml || DEFAULT_OFFER_LETTER_HTML);
  for (const [token, val] of Object.entries(replacements)) {
    html = html.split(token).join(val);
  }
  return html;
}

export async function createOfferLetterTemplate(payload = {}, actor = {}) {
  const scope = await authorizeOfferActor(actor);
  const instituteId = scope.instituteId || actor.instituteId;
  if (!instituteId) {
    throw httpError(400, "Institute scope is required to create offer letter templates");
  }
  const title = String(payload.title || "").trim();
  const htmlTemplate = String(payload.html_template || "").trim();
  if (!title || !htmlTemplate) {
    throw httpError(400, "title and html_template are required");
  }

  const latest = await tbl_offer_letter_template
    .findOne({ institute_id: instituteId })
    .sort({ version: -1 });
  const nextVersion = Number(latest?.version || 0) + 1;

  if (payload.activate !== false) {
    await tbl_offer_letter_template.updateMany(
      { institute_id: instituteId, is_active: true },
      { $set: { is_active: false } },
    );
  }

  return tbl_offer_letter_template.create({
    institute_id: instituteId,
    title,
    version: nextVersion,
    is_active: payload.activate !== false,
    html_template: htmlTemplate,
    created_by: actor.userId,
  });
}

export async function listOfferLetterTemplates(query = {}, actor = {}) {
  const scope = await authorizeOfferActor(actor, {
    instituteId: query.institute_id || query.instituteId,
  });
  const filter = {};
  if (scope.instituteId) filter.institute_id = scope.instituteId;
  const cursor = tbl_offer_letter_template.find(filter);
  if (typeof cursor?.sort === "function") {
    return await cursor.sort({ version: -1 }).lean();
  }
  return await cursor;
}

export async function previewOfferLetter(offerId, query = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  const template = query.templateId
    ? await tbl_offer_letter_template.findById(toObjectId(query.templateId, "templateId"))
    : typeof tbl_offer_letter_template.findOne === "function"
      ? await tbl_offer_letter_template
          .findOne({ institute_id: offer.institute_id, is_active: true })
          .sort({ version: -1 })
      : null;

  const renderedHtml = renderOfferLetterHtml({
    offer,
    templateHtml: template?.html_template || DEFAULT_OFFER_LETTER_HTML,
  });

  return {
    offer_id: offer._id,
    offer_number: offer.offer_number,
    template_id: template?._id || null,
    template_version: template?.version || 1,
    rendered_html: renderedHtml,
    package_summary: offer.package_breakdown || {
      currency: offer.currency,
      total_ctc: offer.ctc,
      fixed_ctc: offer.fixed_compensation,
      variable_ctc: offer.variable_compensation,
    },
  };
}

export async function generateOfferLetter(offerId, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  if ([OFFER_STATUS.WITHDRAWN, OFFER_STATUS.CANCELLED].includes(offer.status)) {
    throw httpError(409, `Cannot generate letter for '${offer.status}' offer`);
  }

  const existingCurrent = await tbl_offer_letter.findOne({
    offer_id: offer._id,
    is_current: true,
  });

  if (
    existingCurrent &&
    [
      OFFER_LETTER_STATUS.ISSUED,
      OFFER_LETTER_STATUS.VIEWED,
      OFFER_LETTER_STATUS.ACCEPTED,
    ].includes(existingCurrent.status)
  ) {
    const reason = String(payload.correction_reason || "").trim();
    if (reason.length < 5) {
      throw httpError(
        409,
        "Issued offer letter cannot be overwritten silently; provide correction_reason (min 5 chars) to create a new version",
        "CORRECTION_REASON_REQUIRED",
      );
    }
  }

  const template = payload.template_id
    ? await tbl_offer_letter_template.findById(toObjectId(payload.template_id, "template_id"))
    : null;

  const renderedHtml = renderOfferLetterHtml({
    offer,
    templateHtml: template?.html_template || DEFAULT_OFFER_LETTER_HTML,
  });
  const checksum = crypto.createHash("sha256").update(renderedHtml, "utf8").digest("hex");

  const nextVersion = existingCurrent ? Number(existingCurrent.version || 1) + 1 : 1;
  if (existingCurrent) {
    existingCurrent.is_current = false;
    await existingCurrent.save();
  }

  const letterNumber = `OL-${new Date().getUTCFullYear()}-${String(offer.offer_number || "").replace(/\D/g, "").slice(-6) || "000001"}-V${nextVersion}`;
  const storageKey = `private/offers/${offer.institute_id}/${offer._id}/v${nextVersion}.pdf`;

  const letter = await tbl_offer_letter.create({
    institute_id: offer.institute_id,
    offer_id: offer._id,
    application_id: offer.application_id,
    student_id: offer.student_id,
    company_id: offer.company_id,
    job_id: offer.job_id,
    placement_drive_id: offer.placement_drive_id || null,
    letter_number: letterNumber,
    template_id: template?._id || null,
    template_version: template?.version || 1,
    version: nextVersion,
    is_current: true,
    status: OFFER_LETTER_STATUS.GENERATED,
    regeneration_reason: String(payload.correction_reason || "").trim(),
    rendered_html: renderedHtml,
    offer_snapshot: offer.offer_snapshot,
    package_snapshot: offer.package_breakdown || {
      currency: offer.currency,
      total_ctc: offer.ctc,
      fixed_ctc: offer.fixed_compensation,
      variable_ctc: offer.variable_compensation,
    },
    file_name: `${offer.offer_number}-v${nextVersion}.pdf`,
    mime_type: "application/pdf",
    storage_key: storageKey,
    file_size: Buffer.byteLength(renderedHtml, "utf8"),
    checksum_sha256: checksum,
    generated_by: actor.userId,
    generated_at: new Date(),
  });

  await writeAptitudeAudit({
    actor,
    targetId: letter._id,
    targetModel: "tbl_offer_letter",
    instituteId: offer.institute_id,
    companyId: offer.company_id,
    action: nextVersion > 1 ? "OFFER_LETTER_REGENERATED" : "OFFER_LETTER_GENERATED",
    changedFields: ["version", "letter_number", "checksum_sha256"],
    metadata: { offer_id: String(offer._id), version: nextVersion, letter_number: letterNumber },
  });

  return letter;
}

export async function submitOfferLetterForApproval(offerId, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");
  await authorizeOfferActor(actor, { instituteId: offer.institute_id, companyId: offer.company_id });

  const letter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  if (!letter) throw httpError(404, "Generate an offer letter before submitting for approval");
  if (![OFFER_LETTER_STATUS.DRAFT, OFFER_LETTER_STATUS.GENERATED].includes(letter.status)) {
    throw httpError(409, `Cannot submit offer letter in '${letter.status}' state`);
  }

  letter.status = OFFER_LETTER_STATUS.PENDING_APPROVAL;
  await letter.save();
  offer.status = OFFER_STATUS.PENDING_APPROVAL;
  offer.approval_status = OFFER_APPROVAL_STATUS.PENDING;
  await offer.save();

  await writeAptitudeAudit({
    actor,
    targetId: letter._id,
    targetModel: "tbl_offer_letter",
    instituteId: offer.institute_id,
    action: "OFFER_LETTER_SUBMITTED_FOR_APPROVAL",
    changedFields: ["status"],
  });

  return letter;
}

export async function approveOfferLetter(offerId, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");
  await authorizeOfferActor(actor, { instituteId: offer.institute_id, companyId: offer.company_id });

  const letter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  if (!letter) throw httpError(404, "Offer letter not found");
  if (letter.status === OFFER_LETTER_STATUS.APPROVED) return letter;
  if (
    ![OFFER_LETTER_STATUS.PENDING_APPROVAL, OFFER_LETTER_STATUS.GENERATED].includes(letter.status)
  ) {
    throw httpError(409, `Cannot approve offer letter in '${letter.status}' state`);
  }

  letter.status = OFFER_LETTER_STATUS.APPROVED;
  letter.approved_by = actor.userId;
  letter.approved_at = new Date();
  await letter.save();

  offer.status = OFFER_STATUS.APPROVED;
  offer.approval_status = OFFER_APPROVAL_STATUS.APPROVED;
  offer.approved_by = actor.userId;
  offer.approved_at = new Date();
  if (payload.comment) offer.approval_comment = String(payload.comment).trim();
  await offer.save();

  await writeAptitudeAudit({
    actor,
    targetId: letter._id,
    targetModel: "tbl_offer_letter",
    instituteId: offer.institute_id,
    action: "OFFER_LETTER_APPROVED",
    changedFields: ["status", "approved_by"],
  });

  return letter;
}

export async function issueOfferLetter(offerId, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");
  await authorizeOfferActor(actor, { instituteId: offer.institute_id, companyId: offer.company_id });

  const idempotencyKey = payload.idempotency_key ? String(payload.idempotency_key).trim() : undefined;
  if (idempotencyKey) {
    const replay = await tbl_offer_letter.findOne({ idempotency_key: idempotencyKey });
    if (replay) return { letter: replay, idempotent_replay: true };
  }

  const letter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  if (!letter) throw httpError(404, "Generate an offer letter before issuing");

  if (letter.status === OFFER_LETTER_STATUS.ISSUED) {
    return { letter, idempotent_replay: true };
  }

  if (letter.status === OFFER_LETTER_STATUS.PENDING_APPROVAL) {
    throw httpError(409, "Offer letter must be approved before issuance");
  }
  if (![OFFER_LETTER_STATUS.APPROVED, OFFER_LETTER_STATUS.GENERATED].includes(letter.status)) {
    throw httpError(409, `Cannot issue offer letter in '${letter.status}' state`);
  }

  letter.status = OFFER_LETTER_STATUS.ISSUED;
  letter.issued_by = actor.userId;
  letter.issued_at = new Date();
  if (payload.expiry_date) letter.expiry_date = new Date(payload.expiry_date);
  if (idempotencyKey) letter.idempotency_key = idempotencyKey;
  await letter.save();

  offer.status = OFFER_STATUS.SENT;
  offer.approval_status = OFFER_APPROVAL_STATUS.APPROVED;
  await offer.save();

  await writeAptitudeAudit({
    actor,
    targetId: letter._id,
    targetModel: "tbl_offer_letter",
    instituteId: offer.institute_id,
    companyId: offer.company_id,
    action: "OFFER_LETTER_ISSUED",
    changedFields: ["status", "issued_at"],
    metadata: { letter_number: letter.letter_number, version: letter.version },
  });

  await recordRoundHistoryEvent({
    institute_id: offer.institute_id,
    application_id: offer.application_id,
    student_id: offer.student_id,
    placement_drive_id: offer.placement_drive_id,
    job_id: offer.job_id,
    event_type: "OFFER_LETTER_ISSUED",
    event_status: OFFER_LETTER_STATUS.ISSUED,
    title: `Offer Letter Issued (${letter.letter_number})`,
    summary: `Official offer letter issued for ${offer.job_title}`,
    actor_id: actor.userId,
    actor_role: actor.role,
    event_source: ROUND_HISTORY_EVENT_SOURCE.OFFER,
    source_entity: "tbl_offer_letter",
    source_entity_id: letter._id,
    event_key: `OFFER_LETTER_ISSUED:${letter._id}`,
    visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE_VISIBLE,
    metadata: { letter_number: letter.letter_number, version: letter.version },
  });

  if (offer.student_id) {
    await dispatchApplicationNotification({
      eventType: "OFFER_LETTER_ISSUED",
      applicationId: offer.application_id,
      driveId: offer.placement_drive_id,
      instituteId: offer.institute_id,
      recipients: [{ userId: offer.student_id, role: "Student" }],
      idempotencySuffix: String(letter._id),
      context: {
        title: "Official Offer Letter Available",
        message: `Your offer letter (${letter.letter_number}) for ${offer.job_title} is now available on your student offers portal.`,
        link: `/dashboard/student/offers/${offer._id}`,
      },
    });
  }

  return { letter, idempotent_replay: false };
}

export async function getOfferLetter(offerId, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");
  if (!actor?.userId) throw httpError(401, "Authentication required");

  const letter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  if (!letter) throw httpError(404, "Offer letter not found");

  if (actor.role === "Student") {
    if (String(offer.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's offer letter");
    }
    if (!STUDENT_VISIBLE_LETTER_STATUSES.has(letter.status)) {
      throw httpError(403, "Offer letter has not been issued yet");
    }
    if (letter.status === OFFER_LETTER_STATUS.ISSUED) {
      letter.status = OFFER_LETTER_STATUS.VIEWED;
      letter.viewed_at = new Date();
      await letter.save();
    }
    return {
      _id: letter._id,
      offer_id: letter.offer_id,
      letter_number: letter.letter_number,
      version: letter.version,
      status: letter.status,
      rendered_html: letter.rendered_html,
      package_snapshot: letter.package_snapshot,
      offer_snapshot: {
        company_name: letter.offer_snapshot?.company_name,
        job_title: letter.offer_snapshot?.job_title,
        joining_date: letter.offer_snapshot?.joining_date,
        joining_location: letter.offer_snapshot?.joining_location,
      },
      issued_at: letter.issued_at,
      expiry_date: letter.expiry_date,
    };
  }

  await authorizeOfferActor(actor, { instituteId: offer.institute_id, companyId: offer.company_id });
  return letter;
}

export async function getOfferLetterVersions(offerId, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");
  await authorizeOfferActor(actor, { instituteId: offer.institute_id, companyId: offer.company_id });

  return tbl_offer_letter.find({ offer_id: offer._id });
}

export async function downloadOfferLetter(letterId, actor = {}) {
  const validLetterId = toObjectId(letterId, "letterId");
  if (!actor?.userId) throw httpError(401, "Authentication required");

  const letter = await tbl_offer_letter.findById(validLetterId);
  if (!letter) throw httpError(404, "Offer letter not found");

  if (actor.role === "Student") {
    if (String(letter.student_id) !== String(actor.userId)) {
      throw httpError(403, "Access denied to another student's offer letter");
    }
    if (!STUDENT_VISIBLE_LETTER_STATUSES.has(letter.status)) {
      throw httpError(403, "Offer letter is not available for download yet");
    }
  } else {
    await authorizeOfferActor(actor, {
      instituteId: letter.institute_id,
      companyId: letter.company_id,
    });
  }

  let buffer;
  let mimeType = "application/pdf";
  try {
    buffer = await generatePdfFromHtml(letter.rendered_html);
  } catch {
    buffer = Buffer.from(letter.rendered_html, "utf8");
    mimeType = "text/html; charset=utf-8";
  }

  await writeAptitudeAudit({
    actor,
    targetId: letter._id,
    targetModel: "tbl_offer_letter",
    instituteId: letter.institute_id,
    action: "OFFER_LETTER_DOWNLOADED",
    metadata: { version: letter.version },
  });

  return {
    fileName: letter.file_name,
    mimeType,
    buffer,
  };
}

export async function respondToOfferLetter(offerId, payload = {}, actor = {}) {
  if (!actor?.userId || actor.role !== "Student") {
    throw httpError(403, "Only the candidate student can accept or decline an offer");
  }
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");
  if (String(offer.student_id) !== String(actor.userId)) {
    throw httpError(403, "Access denied to another student's offer");
  }

  const letter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  if (!letter || !STUDENT_VISIBLE_LETTER_STATUSES.has(letter.status)) {
    throw httpError(409, "No issued offer letter is available to respond to");
  }
  if (![OFFER_LETTER_STATUS.ISSUED, OFFER_LETTER_STATUS.VIEWED].includes(letter.status)) {
    throw httpError(409, `Offer letter is already in '${letter.status}' state`);
  }

  const decision = String(payload.decision || "").trim().toUpperCase();
  if (!["ACCEPT", "DECLINE"].includes(decision)) {
    throw httpError(400, "decision must be ACCEPT or DECLINE");
  }

  const nextStatus =
    decision === "ACCEPT" ? OFFER_LETTER_STATUS.ACCEPTED : OFFER_LETTER_STATUS.DECLINED;

  letter.status = nextStatus;
  letter.responded_at = new Date();
  await letter.save();

  offer.status = decision === "ACCEPT" ? OFFER_STATUS.ACCEPTED : OFFER_STATUS.DECLINED;
  await offer.save();

  await writeAptitudeAudit({
    actor,
    targetId: letter._id,
    targetModel: "tbl_offer_letter",
    instituteId: offer.institute_id,
    action: decision === "ACCEPT" ? "OFFER_ACCEPTED" : "OFFER_DECLINED",
    changedFields: ["status", "responded_at"],
  });

  return { offer, letter };
}

export async function withdrawOrCancelOfferLetter(offerId, payload = {}, actor = {}) {
  const reason = String(payload.reason || "").trim();
  if (reason.length < 5) {
    throw httpError(400, "A clear reason (minimum 5 characters) is required");
  }
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");
  await authorizeOfferActor(actor, { instituteId: offer.institute_id, companyId: offer.company_id });

  const action = String(payload.action || "CANCEL").toUpperCase();
  const targetStatus =
    action === "WITHDRAW" ? OFFER_STATUS.WITHDRAWN : OFFER_STATUS.CANCELLED;

  offer.status = targetStatus;
  await offer.save();

  const letter = await tbl_offer_letter.findOne({ offer_id: offer._id, is_current: true });
  if (letter) {
    letter.status = targetStatus;
    letter.regeneration_reason = reason;
    await letter.save();
  }

  await writeAptitudeAudit({
    actor,
    targetId: offer._id,
    targetModel: "tbl_offer",
    instituteId: offer.institute_id,
    action: action === "WITHDRAW" ? "OFFER_WITHDRAWN" : "OFFER_CANCELLED",
    changedFields: ["status"],
    metadata: { reason },
  });

  return { offer, letter };
}
