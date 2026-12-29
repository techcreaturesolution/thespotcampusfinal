import React, { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import { normalizeRole } from "../../common/utils/roleUtils";

const STATUS_BADGE = {
  Active: "bg-emerald-100 text-emerald-800",
  Inactive: "bg-amber-100 text-amber-800",
  Suspended: "bg-rose-100 text-rose-800",
};

const EMPTY_FORM = {
  full_name: "",
  email: "",
  phone: "",
  role: "",
  provisioning_mode: "DIRECT_PASSWORD",
  password: "",
  university_id: "",
  college_id: "",
  department_ids: [],
  assigned_batches: [],
  assigned_exam_ids: [],
  assigned_interview_ids: [],
  assigned_student_ids: [],
  permissions: [],
};

export default function RolePermissionsManager() {
  const outlet = useOutletContext() || {};
  const actorCanonical = normalizeRole(outlet?.canonicalRole || outlet?.role);
  const isSuperAdmin = actorCanonical === "Super Admin";

  const [registry, setRegistry] = useState(null);
  const [scopeOptions, setScopeOptions] = useState({
    universities: [],
    colleges: [],
    branches: [],
    batches: [],
    exams: [],
    interviews: [],
    students: [],
  });
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [selectedUserId, setSelectedUserId] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("permissions");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [customBatch, setCustomBatch] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdInviteInfo, setCreatedInviteInfo] = useState(null);

  const [scopeDraft, setScopeDraft] = useState(null);
  const [savingScope, setSavingScope] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  async function loadInitial() {
    setLoading(true);
    try {
      const [regRes, optRes, usersRes] = await Promise.all([
        customFetch.get("/rbac/registry"),
        customFetch.get("/rbac/scope-options"),
        customFetch.get("/rbac/users"),
      ]);
      setRegistry(regRes.data);
      setScopeOptions(optRes.data || {});
      setUsers(usersRes.data?.users || []);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load RBAC management data");
    } finally {
      setLoading(false);
    }
  }

  async function loadUsers(params = {}) {
    try {
      const query = new URLSearchParams();
      if (params.search ?? search) query.set("search", params.search ?? search);
      if (params.role ?? roleFilter) query.set("role", params.role ?? roleFilter);
      if (params.status ?? statusFilter) query.set("status", params.status ?? statusFilter);
      const { data } = await customFetch.get(`/rbac/users?${query.toString()}`);
      setUsers(data?.users || []);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to filter users");
    }
  }

  async function loadUserDetail(userId) {
    if (!userId) return;
    setSelectedUserId(userId);
    setDetailLoading(true);
    try {
      const { data } = await customFetch.get(`/rbac/users/${userId}`);
      setSelectedDetail(data);
      const u = data.user;
      setScopeDraft({
        university_id: u?.university_id?._id || u?.university_id || "",
        college_id: u?.college_id?._id || u?.college_id || "",
        department_ids: (u?.department_ids || []).map((d) => d._id || d),
        assigned_batches: u?.assigned_batches || [],
        assigned_exam_ids: (u?.assigned_exam_ids || []).map((e) => e._id || e),
        assigned_interview_ids: (u?.assigned_interview_ids || []).map((i) => i._id || i),
        assigned_student_ids: (u?.assigned_student_ids || []).map((s) => s._id || s),
      });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load user details");
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    loadInitial();
  }, []);

  const allowedTargetRoles = useMemo(
    () => registry?.allowedTargetRoles || [],
    [registry],
  );
  const catalog = useMemo(() => registry?.rolePermissionCatalog || {}, [registry]);

  function openCreateModal() {
    const defaultRole = allowedTargetRoles[0] || "";
    const defaultUni = scopeOptions.universities?.length === 1 ? scopeOptions.universities[0]._id : "";
    const defaultCol = scopeOptions.colleges?.length === 1 ? scopeOptions.colleges[0]._id : "";
    setForm({
      ...EMPTY_FORM,
      role: defaultRole,
      university_id: defaultUni,
      college_id: defaultCol,
    });
    setCreatedInviteInfo(null);
    setShowCreateModal(true);
  }

  function toggleArrayField(setter, key, value) {
    setter((prev) => {
      const set = new Set(prev[key] || []);
      if (set.has(value)) set.delete(value);
      else set.add(value);
      return { ...prev, [key]: [...set] };
    });
  }

  function addCustomBatch(setter, currentBatches) {
    const trimmed = customBatch.trim();
    if (!trimmed) return;
    if (!currentBatches.includes(trimmed)) {
      setter((prev) => ({ ...prev, assigned_batches: [...(prev.assigned_batches || []), trimmed] }));
    }
    setCustomBatch("");
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    setCreating(true);
    try {
      const payload = {
        ...form,
        university_id: form.university_id || null,
        college_id: form.college_id || null,
      };
      if (form.provisioning_mode === "INVITATION") {
        delete payload.password;
      }
      const { data } = await customFetch.post("/rbac/users", payload);
      toast.success(data?.msg || "User created");
      if (data?.invitation) {
        setCreatedInviteInfo({
          email: data.user?.email,
          inviteUrl: `${window.location.origin}${data.invitation.invitePath}`,
          expiresAt: data.invitation.expiresAt,
        });
      } else {
        setShowCreateModal(false);
      }
      await loadUsers();
      if (data?.user?._id) {
        await loadUserDetail(data.user._id);
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || err?.response?.data?.message || "Failed to create user");
    } finally {
      setCreating(false);
    }
  }

  async function togglePermission(perm) {
    const user = selectedDetail?.user;
    if (!user) return;
    const current = new Set(user.permissions || []);
    const isGranted = current.has(perm);
    try {
      const { data } = await customFetch.patch(`/rbac/users/${user._id}/permissions`, {
        grant: isGranted ? [] : [perm],
        revoke: isGranted ? [perm] : [],
      });
      toast.success("Permissions updated");
      setUsers((prev) =>
        prev.map((u) => (u._id === user._id ? { ...u, permissions: data.permissions } : u)),
      );
      await loadUserDetail(user._id);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update permissions");
    }
  }

  async function handleSaveScope() {
    if (!selectedDetail?.user || !scopeDraft) return;
    setSavingScope(true);
    try {
      await customFetch.patch(`/rbac/users/${selectedDetail.user._id}/scope`, {
        ...scopeDraft,
        university_id: scopeDraft.university_id || null,
        college_id: scopeDraft.college_id || null,
      });
      toast.success("User scope updated");
      await loadUsers();
      await loadUserDetail(selectedDetail.user._id);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update user scope");
    } finally {
      setSavingScope(false);
    }
  }

  async function handleStatusChange(nextStatus) {
    if (!selectedDetail?.user) return;
    setUpdatingStatus(true);
    try {
      const { data } = await customFetch.patch(`/rbac/users/${selectedDetail.user._id}/status`, {
        status: nextStatus,
      });
      toast.success(data?.msg || `Status updated to ${nextStatus}`);
      await loadUsers();
      await loadUserDetail(selectedDetail.user._id);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update status");
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleResendInvite() {
    if (!selectedDetail?.user) return;
    try {
      const { data } = await customFetch.post(`/rbac/users/${selectedDetail.user._id}/resend-invite`);
      toast.success("Invitation regenerated");
      if (data?.invitation?.invitePath) {
        const fullUrl = `${window.location.origin}${data.invitation.invitePath}`;
        setCreatedInviteInfo({
          email: selectedDetail.user.email,
          inviteUrl: fullUrl,
          expiresAt: data.invitation.expiresAt,
        });
      }
      await loadUserDetail(selectedDetail.user._id);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to resend invitation");
    }
  }

  const formColleges = useMemo(() => {
    if (!form.university_id) return scopeOptions.colleges || [];
    return (scopeOptions.colleges || []).filter(
      (c) => String(c.college_university_id) === String(form.university_id),
    );
  }, [form.university_id, scopeOptions.colleges]);

  const formBranches = useMemo(() => {
    if (!form.college_id) return [];
    return (scopeOptions.branches || []).filter(
      (b) => String(b.college_id) === String(form.college_id),
    );
  }, [form.college_id, scopeOptions.branches]);

  const draftColleges = useMemo(() => {
    if (!scopeDraft?.university_id) return scopeOptions.colleges || [];
    return (scopeOptions.colleges || []).filter(
      (c) => String(c.college_university_id) === String(scopeDraft.university_id),
    );
  }, [scopeDraft?.university_id, scopeOptions.colleges]);

  const draftBranches = useMemo(() => {
    if (!scopeDraft?.college_id) return [];
    return (scopeOptions.branches || []).filter(
      (b) => String(b.college_id) === String(scopeDraft.college_id),
    );
  }, [scopeDraft?.college_id, scopeOptions.branches]);

  const selectedUser = selectedDetail?.user;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Role &amp; Permission Management</h1>
          <p className="text-sm text-slate-500">
            Provision scoped institutional staff, assign granular permissions, and manage account lifecycles.
          </p>
        </div>
        {allowedTargetRoles.length > 0 && (
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            + Provision New User
          </button>
        )}
      </div>

      {createdInviteInfo && !showCreateModal && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
          <div className="font-semibold">Invitation Link Ready for {createdInviteInfo.email}</div>
          <div className="mt-1 break-all font-mono text-xs">{createdInviteInfo.inviteUrl}</div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-4">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            loadUsers({ search: e.target.value });
          }}
          placeholder="Search by name or email..."
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
        <select
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            loadUsers({ role: e.target.value });
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All Roles</option>
          {(registry?.canonicalRoles || []).map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            loadUsers({ status: e.target.value });
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
          <option value="Suspended">Suspended</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setSearch("");
            setRoleFilter("");
            setStatusFilter("");
            loadUsers({ search: "", role: "", status: "" });
          }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Reset Filters
        </button>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading accounts...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* User List */}
          <div className="space-y-3 lg:col-span-1">
            {users.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
                No provisioned users found in your scope.
              </div>
            ) : (
              users.map((u) => (
                <button
                  key={u._id}
                  type="button"
                  onClick={() => loadUserDetail(u._id)}
                  className={`w-full rounded-xl border p-4 text-left transition ${
                    selectedUserId === u._id
                      ? "border-indigo-500 bg-indigo-50/50"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-slate-900">{u.full_name}</div>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[u.status] || "bg-slate-100 text-slate-700"}`}>
                      {u.status || "Active"}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">{u.email}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {u.canonical_role || u.role}
                    </span>
                    {u.college_id?.college_name && (
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">
                        {u.college_id.college_name}
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* User Detail Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-2">
            {detailLoading ? (
              <div className="text-sm text-slate-500">Loading user details...</div>
            ) : !selectedUser ? (
              <div className="text-sm text-slate-500">
                Select a user account on the left to view details, permissions, scope, and audit history.
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-bold text-slate-900">{selectedUser.full_name}</h2>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[selectedUser.status] || "bg-slate-100 text-slate-700"}`}>
                        {selectedUser.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {selectedUser.email} • {selectedUser.canonical_role || selectedUser.role}
                      {selectedUser.legacy_role ? ` (Legacy: ${selectedUser.legacy_role})` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selectedUser.provisioning_mode === "INVITATION" && !selectedUser.invite_used_at && (
                      <button
                        type="button"
                        onClick={handleResendInvite}
                        className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        Regenerate Invite
                      </button>
                    )}
                    {selectedUser.status !== "Active" && (
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => handleStatusChange("Active")}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Activate
                      </button>
                    )}
                    {selectedUser.status !== "Suspended" && (
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => handleStatusChange("Suspended")}
                        className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
                      >
                        Suspend
                      </button>
                    )}
                    {selectedUser.status !== "Inactive" && (
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => handleStatusChange("Inactive")}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                      >
                        Deactivate
                      </button>
                    )}
                  </div>
                </div>

                {/* Tabs */}
                <div className="flex gap-2 border-b border-slate-200">
                  {["permissions", "scope", "history"].map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`border-b-2 px-3 py-2 text-xs font-semibold uppercase tracking-wide ${
                        activeTab === tab
                          ? "border-indigo-600 text-indigo-600"
                          : "border-transparent text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      {tab === "history" ? "Audit History" : tab}
                    </button>
                  ))}
                </div>

                {activeTab === "permissions" && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(catalog[selectedUser.canonical_role || selectedUser.role] || [])
                      .filter((perm) => isSuperAdmin || perm !== "RBAC_MANAGE")
                      .map((perm) => {
                        const checked = (selectedUser.permissions || []).includes(perm);
                        return (
                          <label
                            key={perm}
                            className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePermission(perm)}
                            />
                            <span className="font-medium text-slate-800">{perm}</span>
                          </label>
                        );
                      })}
                  </div>
                )}

                {activeTab === "scope" && scopeDraft && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600">University</label>
                        <select
                          value={scopeDraft.university_id}
                          onChange={(e) =>
                            setScopeDraft((prev) => ({
                              ...prev,
                              university_id: e.target.value,
                              college_id: "",
                              department_ids: [],
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="">-- None --</option>
                          {(scopeOptions.universities || []).map((u) => (
                            <option key={u._id} value={u._id}>{u.university_name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600">College</label>
                        <select
                          value={scopeDraft.college_id}
                          onChange={(e) =>
                            setScopeDraft((prev) => ({
                              ...prev,
                              college_id: e.target.value,
                              department_ids: [],
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="">-- None --</option>
                          {draftColleges.map((c) => (
                            <option key={c._id} value={c._id}>{c.college_name}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {draftBranches.length > 0 && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-600">Departments</label>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {draftBranches.map((b) => (
                            <label key={b._id} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
                              <input
                                type="checkbox"
                                checked={scopeDraft.department_ids.includes(b._id)}
                                onChange={() => toggleArrayField(setScopeDraft, "department_ids", b._id)}
                              />
                              <span>{b.branch_name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Assigned Batches</label>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {(scopeOptions.batches || []).map((batch) => (
                          <label key={batch} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
                            <input
                              type="checkbox"
                              checked={scopeDraft.assigned_batches.includes(batch)}
                              onChange={() => toggleArrayField(setScopeDraft, "assigned_batches", batch)}
                            />
                            <span>{batch}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={savingScope}
                      onClick={handleSaveScope}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {savingScope ? "Saving Scope..." : "Save Scope Changes"}
                    </button>
                  </div>
                )}

                {activeTab === "history" && (
                  <div className="space-y-2">
                    {(selectedDetail?.auditLogs || []).length === 0 ? (
                      <div className="text-xs text-slate-500">No audit history recorded yet.</div>
                    ) : (
                      selectedDetail.auditLogs.map((log) => (
                        <div key={log._id} className="rounded-lg border border-slate-200 p-3 text-xs">
                          <div className="flex items-center justify-between font-semibold text-slate-800">
                            <span>{log.action}</span>
                            <span className="text-slate-400">
                              {new Date(log.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <div className="mt-1 text-slate-500">
                            By {log.actor_role} • Changed: {(log.changed_fields || []).join(", ") || "N/A"}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create User Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Provision New Institutional User</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-sm font-semibold text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>

            {createdInviteInfo ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <div className="font-bold">User Provisioned &amp; Invitation Link Generated</div>
                  <p className="mt-1 text-xs">Share this single-use setup link with <strong>{createdInviteInfo.email}</strong>:</p>
                  <div className="mt-2 break-all rounded bg-white p-2 font-mono text-xs text-slate-800">
                    {createdInviteInfo.inviteUrl}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleCreateUser} className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={form.full_name}
                      onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600">Email *</label>
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600">Phone</label>
                    <input
                      type="text"
                      value={form.phone}
                      onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600">Target Role *</label>
                    <select
                      required
                      value={form.role}
                      onChange={(e) => setForm((p) => ({ ...p, role: e.target.value, permissions: [] }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      {allowedTargetRoles.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Provisioning Mode */}
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs font-semibold text-slate-600">Account Activation Mode</div>
                  <div className="mt-2 flex flex-wrap gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        checked={form.provisioning_mode === "INVITATION"}
                        onChange={() => setForm((p) => ({ ...p, provisioning_mode: "INVITATION", password: "" }))}
                      />
                      <span>Send Invitation Setup Link</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        checked={form.provisioning_mode === "DIRECT_PASSWORD"}
                        onChange={() => setForm((p) => ({ ...p, provisioning_mode: "DIRECT_PASSWORD" }))}
                      />
                      <span>Set Initial Password &amp; Email Credentials (Recommended)</span>
                    </label>
                  </div>
                  {form.provisioning_mode === "DIRECT_PASSWORD" && (
                    <input
                      type="password"
                      required
                      value={form.password}
                      onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                      placeholder="Min 8 chars, upper, lower, number/symbol"
                      className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  )}
                </div>

                {/* Scope Selectors */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600">University</label>
                    <select
                      value={form.university_id}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          university_id: e.target.value,
                          college_id: "",
                          department_ids: [],
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">-- Select University --</option>
                      {(scopeOptions.universities || []).map((u) => (
                        <option key={u._id} value={u._id}>{u.university_name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600">College</label>
                    <select
                      value={form.college_id}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, college_id: e.target.value, department_ids: [] }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">-- Select College --</option>
                      {formColleges.map((c) => (
                        <option key={c._id} value={c._id}>{c.college_name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {formBranches.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600">Departments</label>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {formBranches.map((b) => (
                        <label key={b._id} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
                          <input
                            type="checkbox"
                            checked={form.department_ids.includes(b._id)}
                            onChange={() => toggleArrayField(setForm, "department_ids", b._id)}
                          />
                          <span>{b.branch_name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-600">Batches</label>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {[...new Set([...(scopeOptions.batches || []), ...form.assigned_batches])].map((batch) => (
                      <label key={batch} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
                        <input
                          type="checkbox"
                          checked={form.assigned_batches.includes(batch)}
                          onChange={() => toggleArrayField(setForm, "assigned_batches", batch)}
                        />
                        <span>{batch}</span>
                      </label>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      value={customBatch}
                      onChange={(e) => setCustomBatch(e.target.value)}
                      placeholder="Add batch (e.g. 2022-2026)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => addCustomBatch(setForm, form.assigned_batches)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold"
                    >
                      Add
                    </button>
                  </div>
                </div>

                {/* Assignments for Evaluator & Mentor / Coordinator */}
                {(form.role === "Evaluator & Mentor" || form.role === "Academic & Training Coordinator") && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Assigned Exams</label>
                      <div className="mt-1 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                        {(scopeOptions.exams || []).map((ex) => (
                          <label key={ex._id} className="flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={form.assigned_exam_ids.includes(ex._id)}
                              onChange={() => toggleArrayField(setForm, "assigned_exam_ids", ex._id)}
                            />
                            <span className="truncate">{ex.title || ex.exam_name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Assigned Interviews</label>
                      <div className="mt-1 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                        {(scopeOptions.interviews || []).map((iv) => (
                          <label key={iv._id} className="flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={form.assigned_interview_ids.includes(iv._id)}
                              onChange={() => toggleArrayField(setForm, "assigned_interview_ids", iv._id)}
                            />
                            <span className="truncate">{iv.interview_title || iv.round_type}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600">Assigned Students</label>
                      <div className="mt-1 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                        {(scopeOptions.students || []).map((st) => (
                          <label key={st._id} className="flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={form.assigned_student_ids.includes(st._id)}
                              onChange={() => toggleArrayField(setForm, "assigned_student_ids", st._id)}
                            />
                            <span className="truncate">{st.student_name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Module Permissions */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Module Permissions for {form.role}
                  </label>
                  <div className="mt-1 grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2">
                    {(catalog[form.role] || [])
                      .filter((perm) => isSuperAdmin || perm !== "RBAC_MANAGE")
                      .map((perm) => (
                        <label key={perm} className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={form.permissions.includes(perm)}
                            onChange={() => toggleArrayField(setForm, "permissions", perm)}
                          />
                          <span>{perm}</span>
                        </label>
                      ))}
                  </div>
                </div>

                <div className="flex justify-end gap-3 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {creating ? "Provisioning..." : "Create User"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
