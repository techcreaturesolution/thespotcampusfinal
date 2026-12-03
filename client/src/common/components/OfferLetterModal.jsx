import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import { getOfferLetterStatusMeta } from "../../utils/offerLetter";

export default function OfferLetterModal({ isOpen, onClose, offer, onUpdated }) {
  const [letter, setLetter] = useState(null);
  const [previewHtml, setPreviewHtml] = useState("");
  const [versions, setVersions] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [showTemplateForm, setShowTemplateForm] = useState(false);
  const [templateTitle, setTemplateTitle] = useState("");
  const [templateHtml, setTemplateHtml] = useState(
    "<h1>Offer of Employment</h1><p>Dear {{candidate_name}},</p><p>We are pleased to offer you the position of {{job_title}} at {{company_name}} with CTC {{total_ctc}}.</p>",
  );
  const [correctionReason, setCorrectionReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");

  const loadLetterState = useCallback(async () => {
    if (!isOpen || !offer?._id) return;
    setLoading(true);
    setError("");
    try {
      const [prevRes, tplRes] = await Promise.all([
        customFetch.get(
          `/offers/${offer._id}/letter/preview${
            selectedTemplateId ? `?templateId=${selectedTemplateId}` : ""
          }`,
        ),
        customFetch.get("/offers/letter-templates").catch(() => ({ data: { templates: [] } })),
      ]);
      setPreviewHtml(prevRes.data?.rendered_html || "");
      setTemplates(Array.isArray(tplRes.data?.templates) ? tplRes.data.templates : []);

      try {
        const letterRes = await customFetch.get(`/offers/${offer._id}/letter`);
        setLetter(letterRes.data?.letter || null);
      } catch {
        setLetter(null);
      }

      try {
        const verRes = await customFetch.get(`/offers/${offer._id}/letter/versions`);
        setVersions(verRes.data?.versions || []);
      } catch {
        setVersions([]);
      }
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load offer letter");
    } finally {
      setLoading(false);
    }
  }, [isOpen, offer, selectedTemplateId]);

  useEffect(() => {
    loadLetterState();
  }, [loadLetterState]);

  if (!isOpen || !offer) return null;

  const isIssuedOrLater =
    letter && ["ISSUED", "VIEWED", "ACCEPTED"].includes(letter.status);

  const runAction = async (fn, successMsg) => {
    if (acting) return;
    setActing(true);
    setError("");
    try {
      await fn();
      toast.success(successMsg);
      await loadLetterState();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Action failed");
    } finally {
      setActing(false);
    }
  };

  const statusMeta = getOfferLetterStatusMeta(letter?.status || "DRAFT");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Offer Letter — {offer.offer_number}
            </h2>
            <p className="text-xs text-slate-500">
              {offer.job_title} •{" "}
              {letter ? `${letter.letter_number} (v${letter.version})` : "Preview (Not Generated)"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}>
              {statusMeta.label}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600"
            >
              Close
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">Template:</span>
            <select
              aria-label="Select offer letter template"
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2 py-1"
            >
              <option value="">Default Active Template</option>
              {templates.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.title} (v{t.version}{t.is_active ? " • Active" : ""})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setShowTemplateForm((v) => !v)}
            className="rounded border border-indigo-300 bg-white px-2.5 py-1 font-semibold text-indigo-700"
          >
            {showTemplateForm ? "Close Template Form" : "+ Create Template"}
          </button>
        </div>

        {showTemplateForm && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-2 text-xs">
            <div className="font-semibold text-indigo-900">
              New Letter Template (Placeholders: {"{{candidate_name}}"}, {"{{company_name}}"}, {"{{job_title}}"}, {"{{total_ctc}}"})
            </div>
            <input
              type="text"
              placeholder="Template title..."
              value={templateTitle}
              onChange={(e) => setTemplateTitle(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
            />
            <textarea
              rows={3}
              value={templateHtml}
              onChange={(e) => setTemplateHtml(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
            />
            <button
              type="button"
              disabled={acting}
              onClick={() =>
                runAction(async () => {
                  const res = await customFetch.post("/offers/letter-templates", {
                    title: templateTitle,
                    html_template: templateHtml,
                    activate: true,
                  });
                  if (res.data?.template?._id) {
                    setSelectedTemplateId(res.data.template._id);
                  }
                  setShowTemplateForm(false);
                  setTemplateTitle("");
                }, "Offer letter template created")
              }
              className="rounded bg-indigo-600 px-3 py-1.5 font-semibold text-white"
            >
              Save Template
            </button>
          </div>
        )}

        {loading ? (
          <div className="text-sm text-slate-500">Loading offer letter preview...</div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div
              className="rounded-lg bg-white p-4 shadow-xs"
              dangerouslySetInnerHTML={{ __html: letter?.rendered_html || previewHtml }}
            />
          </div>
        )}

        {isIssuedOrLater && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs space-y-2">
            <div className="font-semibold text-amber-900">
              Correction / New Version (Mandatory Reason)
            </div>
            <input
              type="text"
              placeholder="Reason for creating a new letter version (min 5 chars)..."
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
            />
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={acting}
            onClick={() =>
              runAction(
                () =>
                  customFetch.post(`/offers/${offer._id}/letter/generate`, {
                    ...(selectedTemplateId ? { template_id: selectedTemplateId } : {}),
                    ...(isIssuedOrLater ? { correction_reason: correctionReason } : {}),
                  }),
                "Offer letter generated",
              )
            }
            className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700"
          >
            {letter ? "Regenerate Version" : "Generate Letter"}
          </button>

          {letter && ["DRAFT", "GENERATED"].includes(letter.status) && (
            <button
              type="button"
              disabled={acting}
              onClick={() =>
                runAction(
                  () => customFetch.post(`/offers/${offer._id}/letter/submit`, {}),
                  "Submitted for approval",
                )
              }
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
            >
              Submit for Approval
            </button>
          )}

          {letter && ["PENDING_APPROVAL", "GENERATED"].includes(letter.status) && (
            <button
              type="button"
              disabled={acting}
              onClick={() =>
                runAction(
                  () => customFetch.post(`/offers/${offer._id}/letter/approve`, {}),
                  "Offer letter approved",
                )
              }
              className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700"
            >
              Approve
            </button>
          )}

          {letter && ["APPROVED", "GENERATED"].includes(letter.status) && (
            <button
              type="button"
              disabled={acting}
              onClick={() =>
                runAction(
                  () =>
                    customFetch.post(`/offers/${offer._id}/letter/issue`, {
                      idempotency_key: `issue-${offer._id}-v${letter.version}`,
                    }),
                  "Offer letter issued to student",
                )
              }
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Issue Offer Letter
            </button>
          )}

          {letter && (
            <a
              href={`/api/offers/letters/${letter._id}/download`}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              Download
            </a>
          )}

          {letter && !["WITHDRAWN", "CANCELLED"].includes(letter.status) && (
            <button
              type="button"
              disabled={acting}
              onClick={() => {
                const reason = window.prompt("Enter reason to withdraw/cancel letter (min 5 chars):");
                if (!reason || reason.trim().length < 5) return;
                runAction(
                  () =>
                    customFetch.post(`/offers/${offer._id}/letter/withdraw`, {
                      reason: reason.trim(),
                    }),
                  "Offer letter withdrawn",
                );
              }}
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700"
            >
              Withdraw
            </button>
          )}
        </div>

        {versions.length > 0 && (
          <div className="border-t border-slate-100 pt-3 text-xs space-y-1">
            <div className="font-semibold text-slate-700">Document Versions</div>
            {versions.map((v) => (
              <div key={v._id} className="flex justify-between text-slate-600">
                <span>
                  {v.letter_number} (v{v.version}) — {v.status}
                </span>
                <span>{v.generated_at ? new Date(v.generated_at).toLocaleString() : "—"}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
