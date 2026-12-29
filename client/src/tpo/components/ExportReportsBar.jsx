import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import {
  DREAM_CLASSIFICATION_OPTIONS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_REPORT_TYPES,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
  VERIFICATION_STATUS_OPTIONS,
} from "../../utils/placementAnalytics";

export default function ExportReportsBar({ sharedFilters = null }) {
  const [searchParams] = useSearchParams();
  const [reportType, setReportType] = useState("departmentWise");
  const [format, setFormat] = useState("xlsx");
  const [filters, setFilters] = useState({
    academic_year: searchParams.get("academic_year") || "",
    fromAcademicYear: searchParams.get("fromAcademicYear") || "",
    toAcademicYear: searchParams.get("toAcademicYear") || "",
    batch: searchParams.get("batch") || "",
    department_id: searchParams.get("department_id") || "",
    course_id: searchParams.get("course_id") || "",
    company_id: searchParams.get("company_id") || "",
    placement_drive_id: searchParams.get("placement_drive_id") || "",
    job_id: searchParams.get("job_id") || "",
    placement_type: searchParams.get("placement_type") || "",
    dream_classification: searchParams.get("dream_classification") || "",
    verification_status: searchParams.get("verification_status") || "",
    start_date: searchParams.get("start_date") || "",
    end_date: searchParams.get("end_date") || "",
  });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  // Sync from URL searchParams or explicit sharedFilters prop from dashboard
  useEffect(() => {
    if (sharedFilters && typeof sharedFilters === "object") {
      setFilters((prev) => ({ ...prev, ...sharedFilters }));
    }
  }, [sharedFilters]);

  useEffect(() => {
    if (sharedFilters) return;
    setFilters((prev) => ({
      ...prev,
      academic_year: searchParams.get("academic_year") || prev.academic_year,
      batch: searchParams.get("batch") || prev.batch,
      department_id: searchParams.get("department_id") || prev.department_id,
      course_id: searchParams.get("course_id") || prev.course_id,
      company_id: searchParams.get("company_id") || prev.company_id,
      placement_drive_id:
        searchParams.get("placement_drive_id") || prev.placement_drive_id,
      job_id: searchParams.get("job_id") || prev.job_id,
      placement_type: searchParams.get("placement_type") || prev.placement_type,
      dream_classification:
        searchParams.get("dream_classification") || prev.dream_classification,
      verification_status:
        searchParams.get("verification_status") || prev.verification_status,
      start_date: searchParams.get("start_date") || prev.start_date,
      end_date: searchParams.get("end_date") || prev.end_date,
    }));
  }, [searchParams, sharedFilters]);

  function updateField(key, value) {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  async function handleExport() {
    if (downloading) return;
    setDownloading(true);
    setError("");
    setStatusMessage("");
    try {
      const params = new URLSearchParams();
      params.set("reportType", reportType);
      params.set("format", format);

      Object.entries(filters).forEach(([k, v]) => {
        if (v !== null && v !== undefined && String(v).trim() !== "") {
          params.set(k, String(v).trim());
        }
      });

      const response = await customFetch.get(`/analytics/export?${params.toString()}`, {
        responseType: "blob",
      });

      const disposition = response?.headers?.["content-disposition"] || "";
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const filename = match?.[1] || `${reportType}.${format}`;

      const blob = new Blob([response.data], {
        type:
          response?.headers?.["content-type"] ||
          (format === "xlsx"
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : format === "pdf"
            ? "application/pdf"
            : "text/csv;charset=utf-8"),
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setStatusMessage(`Exported ${filename} successfully.`);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to export analytics report");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Exportable Institutional Reports (S9-08)
          </h2>
          <p className="text-xs text-slate-500">
            Download authoritative S9-01 to S9-10 analytics in CSV, Excel (.xlsx), or PDF (.pdf) with full filter preservation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
        >
          {showAdvanced ? "Hide Advanced Filters" : "Show All Filters"}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <select
          aria-label="Export Report Type"
          value={reportType}
          onChange={(e) => setReportType(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium"
        >
          {EXPORT_REPORT_TYPES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Export Format"
          value={format}
          onChange={(e) => setFormat(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium"
        >
          {EXPORT_FORMAT_OPTIONS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label="Export Academic Year"
          value={filters.academic_year}
          onChange={(e) => updateField("academic_year", e.target.value)}
          placeholder="Academic Year (e.g. 2025-26)"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <input
          type="text"
          aria-label="Export Batch"
          value={filters.batch}
          onChange={(e) => updateField("batch", e.target.value)}
          placeholder="Batch (e.g. 2026)"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <select
          aria-label="Export Placement Type"
          value={filters.placement_type}
          onChange={(e) => updateField("placement_type", e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        >
          {PLACEMENT_ANALYTICS_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={downloading}
          onClick={handleExport}
          className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {downloading ? "Exporting..." : `Export ${format.toUpperCase()}`}
        </button>
      </div>

      {showAdvanced && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
          <input
            type="text"
            value={filters.fromAcademicYear}
            onChange={(e) => updateField("fromAcademicYear", e.target.value)}
            placeholder="From Academic Year"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={filters.toAcademicYear}
            onChange={(e) => updateField("toAcademicYear", e.target.value)}
            placeholder="To Academic Year"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={filters.department_id}
            onChange={(e) => updateField("department_id", e.target.value)}
            placeholder="Department ID"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={filters.course_id}
            onChange={(e) => updateField("course_id", e.target.value)}
            placeholder="Course ID"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={filters.company_id}
            onChange={(e) => updateField("company_id", e.target.value)}
            placeholder="Company ID"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={filters.placement_drive_id}
            onChange={(e) => updateField("placement_drive_id", e.target.value)}
            placeholder="Placement Drive ID"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={filters.job_id}
            onChange={(e) => updateField("job_id", e.target.value)}
            placeholder="Job / Internship ID"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <select
            value={filters.dream_classification}
            onChange={(e) => updateField("dream_classification", e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          >
            {DREAM_CLASSIFICATION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            value={filters.verification_status}
            onChange={(e) => updateField("verification_status", e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          >
            {VERIFICATION_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="date"
              aria-label="Export Start Date"
              value={filters.start_date}
              onChange={(e) => updateField("start_date", e.target.value)}
              className="w-1/2 rounded-lg border border-slate-200 px-2 py-2 text-xs"
            />
            <input
              type="date"
              aria-label="Export End Date"
              value={filters.end_date}
              onChange={(e) => updateField("end_date", e.target.value)}
              className="w-1/2 rounded-lg border border-slate-200 px-2 py-2 text-xs"
            />
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {statusMessage}
        </div>
      )}
    </div>
  );
}
