import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FiUserPlus,
  FiMail,
  FiSearch,
  FiStar,
  FiShield,
  FiPauseCircle,
  FiPlayCircle,
  FiTrash2,
  FiRefreshCw,
  FiXCircle,
  FiAlertCircle,
  FiX,
  FiUsers,
  FiEdit2,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "./Loading";
import IconButton from "./IconButton";
import {
  PRIMARY_ELIGIBLE_RECRUITER_ROLES,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_ROLE_LABELS,
  RECRUITER_ROLE_RANK,
  RECRUITER_ROLES,
  RECRUITER_STATUSES,
  validateLinkExistingRecruiterForm,
  validateRecruiterInviteForm,
} from "../../utils/companyRecruiterValidation";

const STATUS_BADGE = {
  INVITED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
  INACTIVE: "bg-slate-100 text-slate-600 border-slate-200",
  SUSPENDED: "bg-amber-50 text-amber-700 border-amber-200",
  REMOVED: "bg-rose-50 text-rose-700 border-rose-200",
};

const INVITE_BADGE = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  ACCEPTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  EXPIRED: "bg-slate-100 text-slate-600 border-slate-200",
  REVOKED: "bg-rose-50 text-rose-700 border-rose-200",
};

const CompanyRecruitersSection = ({
  companyId,
  companyName = "",
  role = "Company",
  recruiterRole = "COMPANY_ADMIN",
  actorPermissions = RECRUITER_PERMISSIONS,
}) => {
  const isAdminActor = role === "Admin" || role === "Company";
  const effectivePermissions = isAdminActor ? RECRUITER_PERMISSIONS : actorPermissions || [];
  const canManageRecruiters =
    isAdminActor || effectivePermissions.includes("MANAGE_RECRUITERS");
  const canManagePrimary =
    isAdminActor || effectivePermissions.includes("MANAGE_PRIMARY_RECRUITER");
  const actorRank = isAdminActor
    ? Number.POSITIVE_INFINITY
    : RECRUITER_ROLE_RANK[recruiterRole] || 0;

  const allowedAssignableRoles = RECRUITER_ROLES.filter(
    (r) => isAdminActor || (RECRUITER_ROLE_RANK[r] || 0) <= actorRank,
  );

  const [activeTab, setActiveTab] = useState("recruiters");
  const [recruiters, setRecruiters] = useState([]);
  const [primaryRecruiter, setPrimaryRecruiter] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [confirmPrimaryTarget, setConfirmPrimaryTarget] = useState(null);

  const [invitations, setInvitations] = useState([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);

  const [contacts, setContacts] = useState([]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [primaryOnly, setPrimaryOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState("primary_first");

  // Add / Invite Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState("invite"); // "invite" | "existing"
  const [addForm, setAddForm] = useState({
    email: "",
    invitee_name: "",
    user_id: "",
    contact_id: "",
    designation: "",
    department: "",
    recruiter_role: "RECRUITER",
    permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER],
    is_primary: false,
  });
  const [addErrors, setAddErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  // Edit / Role Modal
  const [roleModalTarget, setRoleModalTarget] = useState(null);
  const [roleForm, setRoleForm] = useState({
    recruiter_role: "RECRUITER",
    permissions: [],
    designation: "",
    department: "",
  });

  // Handover Modal for Primary deactivation/removal
  const [handoverModal, setHandoverModal] = useState(null);
  const [replacementId, setReplacementId] = useState("");

  const fetchRecruiters = useCallback(
    async (page = 1) => {
      if (!companyId) return;
      setLoading(true);
      setErrorMsg("");
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "10",
          sort: sortOrder,
        });
        if (search.trim()) params.set("search", search.trim());
        if (statusFilter) params.set("status", statusFilter);
        if (roleFilter) params.set("recruiter_role", roleFilter);
        if (primaryOnly) params.set("is_primary", "true");

        const [{ data }, primaryRes] = await Promise.all([
          customFetch.get(`/companies/${companyId}/recruiters?${params.toString()}`),
          customFetch.get(`/companies/${companyId}/recruiters/primary`).catch(() => ({ data: { recruiter: null } })),
        ]);
        const list = data.recruiters || [];
        setRecruiters(list);
        setPrimaryRecruiter(primaryRes?.data?.recruiter || list.find((r) => r.is_primary) || null);
        setPagination(data.pagination || { page, limit: 10, total: 0, total_pages: 1 });
      } catch (err) {
        setRecruiters([]);
        setErrorMsg(err?.response?.data?.msg || "Failed to load company recruiters");
      } finally {
        setLoading(false);
      }
    },
    [companyId, search, statusFilter, roleFilter, primaryOnly, sortOrder],
  );

  const fetchInvitations = useCallback(async () => {
    if (!companyId || !canManageRecruiters) return;
    setInvitationsLoading(true);
    try {
      const { data } = await customFetch.get(`/companies/${companyId}/recruiter-invitations?limit=50`);
      setInvitations(data.invitations || []);
    } catch {
      setInvitations([]);
    } finally {
      setInvitationsLoading(false);
    }
  }, [companyId, canManageRecruiters]);

  const fetchCompanyContacts = useCallback(async () => {
    if (!companyId || !canManageRecruiters) return;
    try {
      const { data } = await customFetch.get(`/companies/${companyId}/contacts?limit=50`);
      setContacts(data.contacts || []);
    } catch {
      setContacts([]);
    }
  }, [companyId, canManageRecruiters]);

  useEffect(() => {
    fetchRecruiters(1);
  }, [fetchRecruiters]);

  useEffect(() => {
    if (activeTab === "invitations") {
      fetchInvitations();
    }
  }, [activeTab, fetchInvitations]);

  const openAddModal = (mode = "invite") => {
    setAddMode(mode);
    setAddForm({
      email: "",
      invitee_name: "",
      user_id: "",
      contact_id: "",
      designation: "",
      department: "",
      recruiter_role: "RECRUITER",
      permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER.filter((p) =>
        effectivePermissions.includes(p),
      ),
      is_primary: false,
    });
    setAddErrors({});
    fetchCompanyContacts();
    setAddModalOpen(true);
  };

  const handleAddRoleChange = (nextRole) => {
    const defaults = (RECRUITER_ROLE_DEFAULT_PERMISSIONS[nextRole] || []).filter((p) =>
      effectivePermissions.includes(p),
    );
    setAddForm((prev) => ({
      ...prev,
      recruiter_role: nextRole,
      permissions: defaults,
    }));
  };

  const toggleAddPermission = (perm) => {
    if (!effectivePermissions.includes(perm)) return;
    setAddForm((prev) => {
      const has = prev.permissions.includes(perm);
      return {
        ...prev,
        permissions: has ? prev.permissions.filter((p) => p !== perm) : [...prev.permissions, perm],
      };
    });
  };

  const handleSubmitAdd = async (e) => {
    e.preventDefault();
    const errs =
      addMode === "invite"
        ? validateRecruiterInviteForm(addForm)
        : validateLinkExistingRecruiterForm(addForm);
    setAddErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      if (addMode === "invite") {
        await customFetch.post(`/companies/${companyId}/recruiter-invitations`, {
          email: addForm.email.trim(),
          invitee_name: addForm.invitee_name.trim(),
          contact_id: addForm.contact_id || undefined,
          designation: addForm.designation.trim(),
          department: addForm.department.trim(),
          recruiter_role: addForm.recruiter_role,
          permissions: addForm.permissions,
        });
        toast.success("Recruiter invitation sent");
        setAddModalOpen(false);
        setActiveTab("invitations");
        fetchInvitations();
      } else {
        await customFetch.post(`/companies/${companyId}/recruiters`, {
          ...(addForm.user_id.trim() ? { user_id: addForm.user_id.trim() } : { email: addForm.email.trim() }),
          contact_id: addForm.contact_id || undefined,
          designation: addForm.designation.trim(),
          department: addForm.department.trim(),
          recruiter_role: addForm.recruiter_role,
          permissions: addForm.permissions,
          is_primary: addForm.is_primary,
        });
        toast.success("Existing user linked as company recruiter");
        setAddModalOpen(false);
        fetchRecruiters(1);
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to add/invite recruiter");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPromotePrimary = async () => {
    if (!confirmPrimaryTarget) return;
    setSubmitting(true);
    try {
      await customFetch.patch(`/companies/${companyId}/recruiters/${confirmPrimaryTarget._id}/primary`);
      toast.success("Primary recruiter updated");
      setConfirmPrimaryTarget(null);
      fetchRecruiters(pagination.page);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to change primary recruiter");
    } finally {
      setSubmitting(false);
    }
  };

  const executeStatusOrRemove = async (recruiter, nextStatus, replacementPrimaryId = null) => {
    try {
      if (nextStatus === "REMOVED") {
        await customFetch.delete(`/company-recruiters/${recruiter._id}`, {
          data: replacementPrimaryId ? { replacement_primary_recruiter_id: replacementPrimaryId } : {},
        });
        toast.success("Recruiter access removed (user account preserved)");
      } else {
        await customFetch.patch(`/company-recruiters/${recruiter._id}/status`, {
          status: nextStatus,
          ...(replacementPrimaryId ? { replacement_primary_recruiter_id: replacementPrimaryId } : {}),
        });
        toast.success(`Recruiter marked ${nextStatus}`);
      }
      setHandoverModal(null);
      setReplacementId("");
      fetchRecruiters(pagination.page);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update recruiter status");
    }
  };

  const requestStatusChange = (recruiter, nextStatus) => {
    const otherActive = recruiters.filter(
      (r) => r._id !== recruiter._id && r.status === "ACTIVE" && !r.is_deleted,
    );
    if (recruiter.is_primary && nextStatus !== "ACTIVE" && otherActive.length > 0) {
      setReplacementId(otherActive[0]._id);
      setHandoverModal({ recruiter, nextStatus, candidates: otherActive });
      return;
    }
    executeStatusOrRemove(recruiter, nextStatus);
  };

  const openRoleModal = (recruiter) => {
    setRoleModalTarget(recruiter);
    setRoleForm({
      recruiter_role: recruiter.recruiter_role,
      permissions: Array.isArray(recruiter.permissions) ? recruiter.permissions : [],
      designation: recruiter.designation || "",
      department: recruiter.department || "",
    });
  };

  const handleSaveRoleAndMeta = async (e) => {
    e.preventDefault();
    if (!roleModalTarget) return;
    setSubmitting(true);
    try {
      await customFetch.patch(`/company-recruiters/${roleModalTarget._id}/role`, {
        recruiter_role: roleForm.recruiter_role,
        permissions: roleForm.permissions,
      });
      await customFetch.patch(`/company-recruiters/${roleModalTarget._id}`, {
        designation: roleForm.designation,
        department: roleForm.department,
      });
      toast.success("Recruiter role and profile updated");
      setRoleModalTarget(null);
      fetchRecruiters(pagination.page);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update recruiter role");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendInvite = async (inv) => {
    try {
      await customFetch.post(`/recruiter-invitations/${inv._id}/resend`);
      toast.success("Invitation email resent");
      fetchInvitations();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to resend invitation");
    }
  };

  const handleRevokeInvite = async (inv) => {
    try {
      await customFetch.post(`/recruiter-invitations/${inv._id}/revoke`);
      toast.success("Invitation revoked");
      fetchInvitations();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to revoke invitation");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">
            Recruiters &amp; Team Access {companyName ? `— ${companyName}` : ""}
          </h3>
          <p className="text-xs text-slate-500">
            Manage authenticated company recruiters, least-privilege roles, invitations, and primary ownership.
          </p>
        </div>
        {canManageRecruiters && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openAddModal("existing")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              <FiUsers className="w-3.5 h-3.5" /> Link Existing User
            </button>
            <button
              type="button"
              onClick={() => openAddModal("invite")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-indigo-800 cursor-pointer"
            >
              <FiUserPlus className="w-3.5 h-3.5" /> Invite Recruiter
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab("recruiters")}
          className={`px-3 py-2 text-xs font-extrabold border-b-2 transition-colors ${
            activeTab === "recruiters"
              ? "border-[#3730a3] text-[#3730a3]"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          Team Recruiters ({pagination.total})
        </button>
        {canManageRecruiters && (
          <button
            type="button"
            onClick={() => setActiveTab("invitations")}
            className={`px-3 py-2 text-xs font-extrabold border-b-2 transition-colors ${
              activeTab === "invitations"
                ? "border-[#3730a3] text-[#3730a3]"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            Invitations
          </button>
        )}
      </div>

      {activeTab === "recruiters" && (
        <>
          <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-lg bg-amber-100 text-amber-700 shrink-0">
                <FiStar className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                  Primary Recruiter
                </div>
                {primaryRecruiter ? (
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {primaryRecruiter.user?.full_name || primaryRecruiter.user?.email} (
                    {RECRUITER_ROLE_LABELS[primaryRecruiter.recruiter_role] || primaryRecruiter.recruiter_role})
                    {primaryRecruiter.user?.email ? ` • ${primaryRecruiter.user.email}` : ""}
                  </p>
                ) : (
                  <p className="text-xs font-semibold text-amber-700">
                    No active primary recruiter currently assigned.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 bg-slate-50/70 p-3 rounded-xl border border-slate-200/80">
            <div className="md:col-span-4 relative">
              <FiSearch className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, role, designation..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
              />
            </div>
            <div className="md:col-span-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
              >
                <option value="">All Roles</option>
                {RECRUITER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {RECRUITER_ROLE_LABELS[r] || r}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
              >
                <option value="">Active &amp; Inactive</option>
                {RECRUITER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
              >
                <option value="primary_first">Primary First</option>
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="a-z">Role A-Z</option>
              </select>
            </div>
            <div className="md:col-span-2 flex items-center justify-end">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={primaryOnly}
                  onChange={(e) => setPrimaryOnly(e.target.checked)}
                />
                Primary only
              </label>
            </div>
          </div>

          {loading ? (
            <Loading />
          ) : errorMsg ? (
            <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-center">
              <FiAlertCircle className="w-6 h-6 text-rose-500 mx-auto mb-1" />
              <p className="text-xs font-bold text-rose-700">{errorMsg}</p>
            </div>
          ) : recruiters.length === 0 ? (
            <div className="p-8 rounded-xl border border-slate-200 bg-white text-center">
              <FiUsers className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700">No recruiters matched</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Invite team members or link existing users to collaborate on hiring.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {recruiters.map((r) => {
                const isRemoved = r.status === "REMOVED" || r.is_deleted;
                const displayName = r.user?.full_name || "Recruiter Account";
                const targetRank = RECRUITER_ROLE_RANK[r.recruiter_role] || 0;
                const canModifyTarget =
                  canManageRecruiters && !isRemoved && (isAdminActor || targetRank <= actorRank);
                return (
                  <div
                    key={r._id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900 truncate">
                          {displayName}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-[#3730a3] border border-indigo-200">
                          {RECRUITER_ROLE_LABELS[r.recruiter_role] || r.recruiter_role}
                        </span>
                        {r.is_primary && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <FiStar className="w-3 h-3" /> Primary
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            STATUS_BADGE[r.status] || STATUS_BADGE.ACTIVE
                          }`}
                        >
                          {r.status}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-500">
                          {r.permissions?.length || 0} permissions
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        {r.user?.email && (
                          <span className="inline-flex items-center gap-1">
                            <FiMail className="w-3 h-3 text-slate-400" /> {r.user.email}
                          </span>
                        )}
                        {(r.designation || r.department) && (
                          <span className="text-slate-400">
                            {[r.designation, r.department].filter(Boolean).join(" • ")}
                          </span>
                        )}
                        {r.contact && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                            Contact: {r.contact.display_name}
                          </span>
                        )}
                      </div>
                    </div>

                    {canModifyTarget && (
                      <div className="flex items-center gap-1 shrink-0">
                        {canManagePrimary &&
                          !r.is_primary &&
                          r.status === "ACTIVE" &&
                          PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes(r.recruiter_role) && (
                            <IconButton
                              variant="neutral"
                              title="Set as Primary"
                              onClick={() => setConfirmPrimaryTarget(r)}
                            >
                              <FiStar className="w-3.5 h-3.5 text-amber-600" />
                            </IconButton>
                          )}
                        <IconButton
                          variant="neutral"
                          title="Change Role & Permissions"
                          onClick={() => openRoleModal(r)}
                        >
                          <FiEdit2 className="w-3.5 h-3.5" />
                        </IconButton>
                        {r.status === "ACTIVE" ? (
                          <IconButton
                            variant="neutral"
                            title="Deactivate Recruiter"
                            onClick={() => requestStatusChange(r, "INACTIVE")}
                          >
                            <FiPauseCircle className="w-3.5 h-3.5 text-amber-600" />
                          </IconButton>
                        ) : (
                          <IconButton
                            variant="success"
                            title="Activate Recruiter"
                            onClick={() => requestStatusChange(r, "ACTIVE")}
                          >
                            <FiPlayCircle className="w-3.5 h-3.5" />
                          </IconButton>
                        )}
                        <IconButton
                          variant="danger"
                          title="Remove from Company"
                          onClick={() => requestStatusChange(r, "REMOVED")}
                        >
                          <FiTrash2 className="w-3.5 h-3.5" />
                        </IconButton>
                      </div>
                    )}
                  </div>
                );
              })}

              {pagination.total_pages > 1 && (
                <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
                  <span>
                    Page {pagination.page} of {pagination.total_pages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pagination.page <= 1}
                      onClick={() => fetchRecruiters(pagination.page - 1)}
                      className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={pagination.page >= pagination.total_pages}
                      onClick={() => fetchRecruiters(pagination.page + 1)}
                      className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === "invitations" && canManageRecruiters && (
        <div className="space-y-2.5">
          {invitationsLoading ? (
            <Loading />
          ) : invitations.length === 0 ? (
            <div className="p-8 rounded-xl border border-slate-200 bg-white text-center">
              <FiMail className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700">No recruiter invitations yet</p>
            </div>
          ) : (
            invitations.map((inv) => (
              <div
                key={inv._id}
                className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{inv.email}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-[#3730a3] border border-indigo-200">
                      {RECRUITER_ROLE_LABELS[inv.recruiter_role] || inv.recruiter_role}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        INVITE_BADGE[inv.status] || INVITE_BADGE.PENDING
                      }`}
                    >
                      {inv.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {inv.invitee_name ? `${inv.invitee_name} • ` : ""}
                    Expires: {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : "—"}
                    {inv.resend_count > 0 ? ` • Resent ${inv.resend_count}x` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {["PENDING", "EXPIRED"].includes(inv.status) && (
                    <IconButton
                      variant="neutral"
                      title="Resend Invitation"
                      onClick={() => handleResendInvite(inv)}
                    >
                      <FiRefreshCw className="w-3.5 h-3.5" />
                    </IconButton>
                  )}
                  {inv.status === "PENDING" && (
                    <IconButton
                      variant="danger"
                      title="Revoke Invitation"
                      onClick={() => handleRevokeInvite(inv)}
                    >
                      <FiXCircle className="w-3.5 h-3.5" />
                    </IconButton>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Invite / Link Existing Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h4 className="text-base font-extrabold text-slate-900">
                {addMode === "invite" ? "Invite Company Recruiter" : "Link Existing Platform User"}
              </h4>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdd} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Work Email *</label>
                  <input
                    type="email"
                    value={addForm.email}
                    onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                    placeholder="recruiter@company.com"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                  />
                  {addErrors.email && <p className="text-[11px] text-rose-600 mt-1">{addErrors.email}</p>}
                </div>

                {addMode === "invite" ? (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Full Name</label>
                    <input
                      type="text"
                      value={addForm.invitee_name}
                      onChange={(e) => setAddForm({ ...addForm, invitee_name: e.target.value })}
                      placeholder="Optional invitee name"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Or Existing User ID
                    </label>
                    <input
                      type="text"
                      value={addForm.user_id}
                      onChange={(e) => setAddForm({ ...addForm, user_id: e.target.value })}
                      placeholder="Optional ObjectId"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Recruiter Role *</label>
                  <select
                    value={addForm.recruiter_role}
                    onChange={(e) => handleAddRoleChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                  >
                    {allowedAssignableRoles.map((r) => (
                      <option key={r} value={r}>
                        {RECRUITER_ROLE_LABELS[r] || r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Link Company Contact (S2-02)
                  </label>
                  <select
                    value={addForm.contact_id}
                    onChange={(e) => setAddForm({ ...addForm, contact_id: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                  >
                    <option value="">None (Optional)</option>
                    {contacts.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.display_name} ({c.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Designation</label>
                  <input
                    type="text"
                    value={addForm.designation}
                    onChange={(e) => setAddForm({ ...addForm, designation: e.target.value })}
                    placeholder="e.g. Technical Recruiter"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Department</label>
                  <input
                    type="text"
                    value={addForm.department}
                    onChange={(e) => setAddForm({ ...addForm, department: e.target.value })}
                    placeholder="e.g. Talent Acquisition"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none focus:border-[#3730a3]"
                  />
                </div>
              </div>

              <div>
                <p className="text-[11px] font-bold text-slate-600 mb-1.5 flex items-center gap-1">
                  <FiShield className="w-3.5 h-3.5 text-[#3730a3]" /> Permissions (Least Privilege)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-3 bg-slate-50 rounded-xl border border-slate-200">
                  {RECRUITER_PERMISSIONS.map((perm) => {
                    const allowed = effectivePermissions.includes(perm);
                    return (
                      <label
                        key={perm}
                        className={`inline-flex items-center gap-2 text-[11px] font-semibold ${
                          allowed ? "text-slate-700 cursor-pointer" : "text-slate-400 cursor-not-allowed"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!allowed}
                          checked={addForm.permissions.includes(perm)}
                          onChange={() => toggleAddPermission(perm)}
                        />
                        {perm}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-indigo-800 disabled:opacity-50"
                >
                  {submitting
                    ? "Saving..."
                    : addMode === "invite"
                      ? "Send Invitation"
                      : "Link Recruiter"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Role & Permissions Modal */}
      {roleModalTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h4 className="text-base font-extrabold text-slate-900">
                Manage Role — {roleModalTarget.user?.full_name || roleModalTarget.user?.email}
              </h4>
              <button
                type="button"
                onClick={() => setRoleModalTarget(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRoleAndMeta} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Role</label>
                <select
                  value={roleForm.recruiter_role}
                  onChange={(e) => {
                    const nextR = e.target.value;
                    setRoleForm({
                      ...roleForm,
                      recruiter_role: nextR,
                      permissions: (RECRUITER_ROLE_DEFAULT_PERMISSIONS[nextR] || []).filter((p) =>
                        effectivePermissions.includes(p),
                      ),
                    });
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 outline-none"
                >
                  {allowedAssignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {RECRUITER_ROLE_LABELS[r] || r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-3 bg-slate-50 rounded-xl border border-slate-200">
                {RECRUITER_PERMISSIONS.map((perm) => {
                  const allowed = effectivePermissions.includes(perm);
                  return (
                    <label key={perm} className="inline-flex items-center gap-2 text-[11px] font-semibold">
                      <input
                        type="checkbox"
                        disabled={!allowed}
                        checked={roleForm.permissions.includes(perm)}
                        onChange={() =>
                          setRoleForm((prev) => ({
                            ...prev,
                            permissions: prev.permissions.includes(perm)
                              ? prev.permissions.filter((x) => x !== perm)
                              : [...prev.permissions, perm],
                          }))
                        }
                      />
                      {perm}
                    </label>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Designation</label>
                  <input
                    type="text"
                    value={roleForm.designation}
                    onChange={(e) => setRoleForm({ ...roleForm, designation: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Department</label>
                  <input
                    type="text"
                    value={roleForm.department}
                    onChange={(e) => setRoleForm({ ...roleForm, department: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRoleModalTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Primary Handover Modal */}
      {handoverModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <h4 className="text-base font-extrabold text-slate-900">Assign Replacement Primary Recruiter</h4>
            <p className="text-xs text-slate-600">
              Select another active recruiter to become the company primary recruiter before marking{" "}
              <strong>{handoverModal.recruiter.user?.full_name || handoverModal.recruiter.user?.email}</strong>{" "}
              as {handoverModal.nextStatus}.
            </p>
            <select
              value={replacementId}
              onChange={(e) => setReplacementId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
            >
              {handoverModal.candidates.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.user?.full_name || c.user?.email} ({RECRUITER_ROLE_LABELS[c.recruiter_role]})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHandoverModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  executeStatusOrRemove(handoverModal.recruiter, handoverModal.nextStatus, replacementId)
                }
                className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold"
              >
                Confirm Handover
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Primary Assignment Modal */}
      {confirmPrimaryTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <h4 className="text-base font-extrabold text-slate-900">Confirm Primary Recruiter</h4>
            <p className="text-xs text-slate-600">
              Assign{" "}
              <strong>
                {confirmPrimaryTarget.user?.full_name || confirmPrimaryTarget.user?.email}
              </strong>{" "}
              as the primary recruiter{companyName ? ` for ${companyName}` : ""}? Any existing
              primary recruiter will be demoted cleanly.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPrimaryTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmPromotePrimary}
                className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold disabled:opacity-50"
              >
                {submitting ? "Updating..." : "Assign Primary"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompanyRecruitersSection;
