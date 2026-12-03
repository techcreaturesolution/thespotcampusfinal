import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  formatPlacementPackage,
  formatVerificationLabel,
  getPlacementStatusBadgeClass,
  getVerificationStatusBadgeClass,
} from "../../utils/placementRecord";

export default function StudentPlacementPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError("");
      try {
        const { data } = await customFetch.get("/placements/student/my");
        setItems(Array.isArray(data?.items) ? data.items : []);
      } catch (err) {
        setError(err?.response?.data?.msg || "Failed to load your placement record");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Placement Outcome</h1>
        <p className="text-sm text-slate-600">
          Your finalized institute placement record, package snapshot, and verification status.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading placement details...</div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No finalized placement record yet.
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <div
              key={item._id}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-lg font-semibold text-slate-900">
                    {item.company_name_snapshot} — {item.job_title_snapshot}
                  </div>
                  <div className="text-xs text-slate-500">
                    Tier: {item.dream_company_type} • Type: {item.placement_type}
                  </div>
                </div>
                <span
                  className={`text-xs px-2.5 py-1 rounded-full font-medium ${getPlacementStatusBadgeClass(
                    item.placement_status,
                  )}`}
                >
                  {item.placement_status}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 rounded-lg p-3 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Package</div>
                  <div className="font-semibold">
                    {formatPlacementPackage(item.package_snapshot)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Joining Date</div>
                  <div className="font-medium">
                    {item.joining_date
                      ? new Date(item.joining_date).toLocaleDateString()
                      : "Pending Joining"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Verification</div>
                  <div className="mt-0.5">
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-medium ${getVerificationStatusBadgeClass(
                        item.verification_status || (item.verified ? "VERIFIED" : "PENDING"),
                      )}`}
                    >
                      {formatVerificationLabel(item)}
                    </span>
                  </div>
                  {item.verification_status === "REQUIRES_CORRECTION" &&
                    item.verification_remarks && (
                      <div className="text-xs text-amber-700 mt-1">
                        {item.verification_remarks}
                      </div>
                    )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
