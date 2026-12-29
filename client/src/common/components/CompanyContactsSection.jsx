import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FiUserPlus,
  FiSearch,
  FiEdit2,
  FiStar,
  FiPauseCircle,
  FiPlayCircle,
  FiArchive,
  FiMail,
  FiPhone,
  FiAlertCircle,
  FiX,
  FiUsers,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "./Loading";
import IconButton from "./IconButton";
import {
  COMPANY_CONTACT_COMM_METHODS,
  COMPANY_CONTACT_STATUSES,
  COMPANY_CONTACT_TYPES,
  validateCompanyContactForm,
} from "../../utils/companyContactValidation";

const INITIAL_CONTACT_FORM = {
  first_name: "",
  middle_name: "",
  last_name: "",
  job_title: "",
  designation: "",
  department: "",
  contact_type: "Recruiter",
  email: "",
  alternate_email: "",
  phone: "",
  alternate_phone: "",
  extension: "",
  preferred_communication_method: "Email",
  is_primary: false,
};

const STATUS_BADGE = {
  Active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Inactive: "bg-slate-100 text-slate-600 border-slate-200",
  Archived: "bg-rose-50 text-rose-700 border-rose-200",
};

const CompanyContactsSection = ({
  companyId,
  companyName = "",
  role = "Company",
}) => {
  const canManage = ["Admin", "Company", "TPO", "College", "Recruiter", "Super Admin", "TPO / Placement Officer", "College Admin", "Recruiter / Company HR"].includes(role);

  const [contacts, setContacts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [primaryOnly, setPrimaryOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState("primary_first");

  const [formOpen, setFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [formData, setFormData] = useState(INITIAL_CONTACT_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const fetchContacts = useCallback(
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
        if (typeFilter) params.set("contact_type", typeFilter);
        if (primaryOnly) params.set("is_primary", "true");

        const { data } = await customFetch.get(`/companies/${companyId}/contacts?${params.toString()}`);
        setContacts(data.contacts || []);
        setPagination(data.pagination || { page, limit: 10, total: 0, total_pages: 1 });
      } catch (error) {
        setContacts([]);
        setErrorMsg(error?.response?.data?.msg || "Failed to load company contacts");
      } finally {
        setLoading(false);
      }
    },
    [companyId, search, statusFilter, typeFilter, primaryOnly, sortOrder],
  );

  useEffect(() => {
    fetchContacts(1);
  }, [fetchContacts]);

  const openCreateForm = () => {
    setEditingContact(null);
    setFormData(INITIAL_CONTACT_FORM);
    setFormErrors({});
    setFormOpen(true);
  };

  const openEditForm = (contact) => {
    setEditingContact(contact);
    setFormData({
      first_name: contact.first_name || "",
      middle_name: contact.middle_name || "",
      last_name: contact.last_name || "",
      job_title: contact.job_title || "",
      designation: contact.designation || "",
      department: contact.department || "",
      contact_type: contact.contact_type || "Recruiter",
      email: contact.email || "",
      alternate_email: contact.alternate_email || "",
      phone: contact.phone || "",
      alternate_phone: contact.alternate_phone || "",
      extension: contact.extension || "",
      preferred_communication_method: contact.preferred_communication_method || "Email",
      is_primary: Boolean(contact.is_primary),
    });
    setFormErrors({});
    setFormOpen(true);
  };

  const handleFieldChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
    if (formErrors[name]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!canManage) return;

    const errs = validateCompanyContactForm(formData);
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        first_name: formData.first_name.trim(),
        middle_name: formData.middle_name.trim(),
        last_name: formData.last_name.trim(),
        job_title: formData.job_title.trim(),
        designation: formData.designation.trim(),
        department: formData.department.trim(),
        contact_type: formData.contact_type,
        email: formData.email.trim(),
        alternate_email: formData.alternate_email.trim(),
        phone: formData.phone.trim(),
        alternate_phone: formData.alternate_phone.trim(),
        extension: formData.extension.trim(),
        preferred_communication_method: formData.preferred_communication_method,
      };

      if (editingContact) {
        await customFetch.patch(`/company-contacts/${editingContact._id}`, payload);
        toast.success("Contact updated");
      } else {
        await customFetch.post(`/companies/${companyId}/contacts`, {
          ...payload,
          is_primary: Boolean(formData.is_primary),
        });
        toast.success("Contact added");
      }

      setFormOpen(false);
      fetchContacts(pagination.page);
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to save contact");
    } finally {
      setSaving(false);
    }
  };

  const handleSetPrimary = async (contact) => {
    if (!window.confirm(`Set "${contact.display_name || contact.email}" as the Primary Contact?`)) {
      return;
    }
    try {
      await customFetch.patch(`/company-contacts/${contact._id}/primary`);
      toast.success("Primary contact updated");
      fetchContacts(pagination.page);
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to update primary contact");
    }
  };

  const handleChangeStatus = async (contact, nextStatus) => {
    try {
      await customFetch.patch(`/company-contacts/${contact._id}/status`, { status: nextStatus });
      toast.success(`Contact status changed to ${nextStatus}`);
      fetchContacts(pagination.page);
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to update contact status");
    }
  };

  const handleArchive = async (contact) => {
    if (!window.confirm(`Archive "${contact.display_name || contact.email}"?`)) {
      return;
    }
    try {
      await customFetch.delete(`/company-contacts/${contact._id}`);
      toast.success("Contact archived");
      fetchContacts(pagination.page);
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to archive contact");
    }
  };

  return (
    <div className="space-y-4 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">
            Company Contacts {companyName ? `— ${companyName}` : ""}
          </h3>
          <p className="text-xs text-slate-500">
            Manage HR, recruiters, and primary representatives linked to this canonical company.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3730a3] hover:bg-[#2e288a] text-white text-xs font-bold shrink-0"
          >
            <FiUserPlus className="w-4 h-4" /> Add Contact
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-slate-50/70 rounded-xl border border-slate-200 p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="relative lg:col-span-2">
          <FiSearch className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone, or designation..."
            className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
          />
        </div>

        <select
          aria-label="Filter by contact type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
        >
          <option value="">All Roles / Types</option>
          {COMPANY_CONTACT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by contact status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
        >
          <option value="">All Statuses</option>
          {COMPANY_CONTACT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort contacts"
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs"
        >
          <option value="primary_first">Primary First</option>
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="a-z">Name (A-Z)</option>
          <option value="z-a">Name (Z-A)</option>
        </select>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer lg:col-span-2">
          <input
            type="checkbox"
            checked={primaryOnly}
            onChange={(e) => setPrimaryOnly(e.target.checked)}
            className="rounded border-slate-300"
          />
          Show Primary Contact Only
        </label>
      </div>

      {/* Contact List */}
      {loading ? (
        <Loading />
      ) : errorMsg ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-700">
            <FiAlertCircle className="w-4 h-4" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchContacts(pagination.page)}
            className="px-3 py-1 rounded-lg bg-white border border-rose-200 text-xs font-bold text-rose-700"
          >
            Retry
          </button>
        </div>
      ) : contacts.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 text-center bg-white">
          <FiUsers className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">No contacts found</p>
          <p className="text-xs text-slate-500 mt-1">
            Add company representatives for HR, technical coordination, and placement drives.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {contacts.map((c) => {
            const isArchived = c.status === "Archived" || c.is_deleted;
            return (
              <div
                key={c._id}
                className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-sm text-slate-900">
                      {c.display_name || `${c.first_name} ${c.last_name}`}
                    </span>
                    {c.is_primary && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-[#3730a3] border border-indigo-200">
                        <FiStar className="w-3 h-3" /> Primary
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                      {c.contact_type}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        STATUS_BADGE[c.status] || STATUS_BADGE.Active
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>

                  {(c.designation || c.job_title || c.department) && (
                    <p className="text-xs text-slate-500">
                      {[c.designation || c.job_title, c.department].filter(Boolean).join(" • ")}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-4 text-xs text-slate-600 pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <FiMail className="w-3.5 h-3.5 text-slate-400" /> {c.email}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FiPhone className="w-3.5 h-3.5 text-slate-400" /> {c.phone}
                      {c.extension ? ` (ext ${c.extension})` : ""}
                    </span>
                  </div>
                </div>

                {canManage && !isArchived && (
                  <div className="flex items-center gap-1 shrink-0">
                    {!c.is_primary && c.status === "Active" && (
                      <IconButton
                        variant="neutral"
                        title="Set as Primary Contact"
                        onClick={() => handleSetPrimary(c)}
                      >
                        <FiStar className="w-4 h-4 text-indigo-600" />
                      </IconButton>
                    )}
                    <IconButton
                      variant="neutral"
                      title="Edit Contact"
                      onClick={() => openEditForm(c)}
                    >
                      <FiEdit2 className="w-4 h-4" />
                    </IconButton>
                    {c.status === "Active" ? (
                      <IconButton
                        variant="neutral"
                        title="Deactivate Contact"
                        onClick={() => handleChangeStatus(c, "Inactive")}
                      >
                        <FiPauseCircle className="w-4 h-4 text-amber-600" />
                      </IconButton>
                    ) : (
                      <IconButton
                        variant="success"
                        title="Activate Contact"
                        onClick={() => handleChangeStatus(c, "Active")}
                      >
                        <FiPlayCircle className="w-4 h-4" />
                      </IconButton>
                    )}
                    <IconButton
                      variant="danger"
                      title="Archive Contact"
                      onClick={() => handleArchive(c)}
                    >
                      <FiArchive className="w-4 h-4" />
                    </IconButton>
                  </div>
                )}
              </div>
            );
          })}

          {pagination.total_pages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
              <span>
                Page {pagination.page} of {pagination.total_pages} ({pagination.total} contacts)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => fetchContacts(pagination.page - 1)}
                  className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.total_pages}
                  onClick={() => fetchContacts(pagination.page + 1)}
                  className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingContact ? "Edit Company Contact" : "Add Company Contact"}
        >
          <div className="bg-white w-full max-w-2xl max-h-[90vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h4 className="text-sm font-extrabold text-slate-900">
                {editingContact ? "Edit Company Contact" : "Add Company Contact"}
              </h4>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close contact form"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="cc_first_name" className="block text-xs font-bold text-slate-600 mb-1">
                    First Name *
                  </label>
                  <input
                    id="cc_first_name"
                    name="first_name"
                    type="text"
                    value={formData.first_name}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    required
                  />
                  {formErrors.first_name && <p className="text-xs text-rose-600 mt-1">{formErrors.first_name}</p>}
                </div>

                <div>
                  <label htmlFor="cc_middle_name" className="block text-xs font-bold text-slate-600 mb-1">
                    Middle Name
                  </label>
                  <input
                    id="cc_middle_name"
                    name="middle_name"
                    type="text"
                    value={formData.middle_name}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="cc_last_name" className="block text-xs font-bold text-slate-600 mb-1">
                    Last Name *
                  </label>
                  <input
                    id="cc_last_name"
                    name="last_name"
                    type="text"
                    value={formData.last_name}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    required
                  />
                  {formErrors.last_name && <p className="text-xs text-rose-600 mt-1">{formErrors.last_name}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="cc_contact_type" className="block text-xs font-bold text-slate-600 mb-1">
                    Contact Type *
                  </label>
                  <select
                    id="cc_contact_type"
                    name="contact_type"
                    value={formData.contact_type}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {COMPANY_CONTACT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="cc_designation" className="block text-xs font-bold text-slate-600 mb-1">
                    Designation
                  </label>
                  <input
                    id="cc_designation"
                    name="designation"
                    type="text"
                    value={formData.designation}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="cc_department" className="block text-xs font-bold text-slate-600 mb-1">
                    Department
                  </label>
                  <input
                    id="cc_department"
                    name="department"
                    type="text"
                    value={formData.department}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cc_email" className="block text-xs font-bold text-slate-600 mb-1">
                    Official Email *
                  </label>
                  <input
                    id="cc_email"
                    name="email"
                    type="email"
                    value={formData.email}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    required
                  />
                  {formErrors.email && <p className="text-xs text-rose-600 mt-1">{formErrors.email}</p>}
                </div>

                <div>
                  <label htmlFor="cc_alt_email" className="block text-xs font-bold text-slate-600 mb-1">
                    Alternate Email
                  </label>
                  <input
                    id="cc_alt_email"
                    name="alternate_email"
                    type="email"
                    value={formData.alternate_email}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                  {formErrors.alternate_email && (
                    <p className="text-xs text-rose-600 mt-1">{formErrors.alternate_email}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="cc_phone" className="block text-xs font-bold text-slate-600 mb-1">
                    Primary Phone *
                  </label>
                  <input
                    id="cc_phone"
                    name="phone"
                    type="text"
                    value={formData.phone}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                    required
                  />
                  {formErrors.phone && <p className="text-xs text-rose-600 mt-1">{formErrors.phone}</p>}
                </div>

                <div>
                  <label htmlFor="cc_comm" className="block text-xs font-bold text-slate-600 mb-1">
                    Preferred Communication
                  </label>
                  <select
                    id="cc_comm"
                    name="preferred_communication_method"
                    value={formData.preferred_communication_method}
                    onChange={handleFieldChange}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {COMPANY_CONTACT_COMM_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!editingContact && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    name="is_primary"
                    checked={formData.is_primary}
                    onChange={handleFieldChange}
                    className="rounded border-slate-300"
                  />
                  Set as Primary Company Contact
                </label>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold disabled:opacity-50"
                >
                  {saving ? "Saving..." : editingContact ? "Update Contact" : "Save Contact"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompanyContactsSection;
