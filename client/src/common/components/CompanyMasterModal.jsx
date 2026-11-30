import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiX, FiBriefcase, FiUpload, FiTrash2 } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import {
  COMPANY_SIZE_OPTIONS,
  COMPANY_TYPE_OPTIONS,
  validateCompanyMasterForm,
} from "../../utils/companyValidation";

const INITIAL_FORM = {
  company_name: "",
  display_name: "",
  short_name: "",
  company_email: "",
  company_password_initial: "",
  company_type: "Private",
  industry: "",
  sector: "",
  description: "",
  company_website: "",
  official_domain: "",
  company_contact: "",
  alternate_contact: "",
  registration_number: "",
  company_size: "",
  founded_year: "",
  headquarters: "",
  country: "",
  state: "",
  city: "",
  company_address: "",
  postal_code: "",
};

const CompanyMasterModal = ({
  isOpen,
  mode = "view",
  company = null,
  onClose,
  onSaved,
}) => {
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [logoFile, setLogoFile] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (company && mode !== "create") {
      setFormData({
        company_name: company.company_name || "",
        display_name: company.display_name || "",
        short_name: company.short_name || "",
        company_email: company.company_email || "",
        company_password_initial: "",
        company_type: company.company_type || "Private",
        industry: company.industry || "",
        sector: company.sector || "",
        description: company.description || "",
        company_website: company.company_website || "",
        official_domain: company.official_domain || "",
        company_contact: company.company_contact || "",
        alternate_contact: company.alternate_contact || "",
        registration_number: company.registration_number || "",
        company_size: company.company_size || "",
        founded_year: company.founded_year ?? "",
        headquarters: company.headquarters || "",
        country: company.country || "",
        state: company.state || "",
        city: company.city || "",
        company_address: company.company_address || "",
        postal_code: company.postal_code || "",
      });
    } else {
      setFormData(INITIAL_FORM);
    }
    setErrors({});
    setLogoFile(null);
  }, [isOpen, company, mode]);

  if (!isOpen) return null;

  const isView = mode === "view";
  const isCreate = mode === "create";

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleLogoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!validTypes.includes(file.type)) {
      toast.error("Logo must be JPG, PNG, or WEBP");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      toast.error("Logo size must not exceed 3 MB");
      return;
    }
    setLogoFile(file);
  };

  const handleRemoveLogo = async () => {
    if (!company?._id) return;
    setSaving(true);
    try {
      await customFetch.delete(`/companies/${company._id}/logo`);
      toast.success("Company logo removed");
      onSaved?.();
      onClose();
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to remove company logo");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isView) return;

    const validationErrors = validateCompanyMasterForm(formData, { isCreate });
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    try {
      const payload = new FormData();
      const skipKeys = isCreate ? [] : ["company_email", "company_password_initial"];

      Object.entries(formData).forEach(([key, val]) => {
        if (skipKeys.includes(key)) return;
        if (key === "company_password_initial" && !String(val || "").trim()) return;
        payload.append(key, val ?? "");
      });

      if (logoFile) {
        payload.append("company_logo", logoFile);
      }

      if (isCreate) {
        await customFetch.post("/companies", payload);
        toast.success("Company created in canonical master");
      } else {
        await customFetch.patch(`/companies/${company._id}`, payload);
        toast.success("Company master record updated");
      }

      onSaved?.();
      onClose();
    } catch (error) {
      toast.error(error?.response?.data?.msg || "Failed to save company");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Company Master Details"
    >
      <div className="bg-white w-full max-w-3xl max-h-[90vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#3730a3] flex items-center justify-center">
              <FiBriefcase className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {isCreate
                  ? "Add Canonical Company"
                  : isView
                    ? company?.company_name || "Company Details"
                    : `Edit ${company?.company_name || "Company"}`}
              </h2>
              <p className="text-xs text-slate-500">
                Canonical Company Master Record (S2-01)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close company modal"
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/60"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-left">
          {company?.company_logo && !isCreate && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-3">
                <img
                  src={company.company_logo}
                  alt={company.company_name}
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 bg-white"
                />
                <span className="text-xs font-semibold text-slate-600">Current Company Logo</span>
              </div>
              {!isView && (
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  disabled={saving}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 border border-rose-200"
                >
                  <FiTrash2 className="w-3.5 h-3.5" /> Remove Logo
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cm_company_name" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Legal / Company Name *
              </label>
              <input
                id="cm_company_name"
                name="company_name"
                type="text"
                value={formData.company_name}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
                required
              />
              {errors.company_name && <p className="text-xs text-rose-600 mt-1">{errors.company_name}</p>}
            </div>

            <div>
              <label htmlFor="cm_display_name" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Display / Brand Name
              </label>
              <input
                id="cm_display_name"
                name="display_name"
                type="text"
                value={formData.display_name}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_short_name" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Short Name / Acronym
              </label>
              <input
                id="cm_short_name"
                name="short_name"
                type="text"
                value={formData.short_name}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_company_email" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Official Email {isCreate ? "*" : ""}
              </label>
              <input
                id="cm_company_email"
                name="company_email"
                type="email"
                value={formData.company_email}
                onChange={handleChange}
                disabled={isView || !isCreate}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
                required={isCreate}
              />
              {errors.company_email && <p className="text-xs text-rose-600 mt-1">{errors.company_email}</p>}
            </div>

            {isCreate && (
              <div>
                <label htmlFor="cm_password" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Initial Account Password
                </label>
                <input
                  id="cm_password"
                  name="company_password_initial"
                  type="password"
                  placeholder="Min 6 chars (optional default set if blank)"
                  value={formData.company_password_initial}
                  onChange={handleChange}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            )}

            <div>
              <label htmlFor="cm_company_type" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Company Type
              </label>
              <select
                id="cm_company_type"
                name="company_type"
                value={formData.company_type}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-50"
              >
                {COMPANY_TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cm_industry" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Industry
              </label>
              <input
                id="cm_industry"
                name="industry"
                type="text"
                value={formData.industry}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_sector" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Sector
              </label>
              <input
                id="cm_sector"
                name="sector"
                type="text"
                value={formData.sector}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_website" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Website URL
              </label>
              <input
                id="cm_website"
                name="company_website"
                type="url"
                placeholder="https://company.com"
                value={formData.company_website}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
              {errors.company_website && <p className="text-xs text-rose-600 mt-1">{errors.company_website}</p>}
            </div>

            <div>
              <label htmlFor="cm_domain" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Official Domain
              </label>
              <input
                id="cm_domain"
                name="official_domain"
                type="text"
                placeholder="company.com"
                value={formData.official_domain}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_contact" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Contact Phone
              </label>
              <input
                id="cm_contact"
                name="company_contact"
                type="text"
                value={formData.company_contact}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_reg_num" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Registration / CIN / GST
              </label>
              <input
                id="cm_reg_num"
                name="registration_number"
                type="text"
                value={formData.registration_number}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_size" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Company Size
              </label>
              <select
                id="cm_size"
                name="company_size"
                value={formData.company_size}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-50"
              >
                <option value="">Select Size</option>
                {COMPANY_SIZE_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s} employees
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cm_founded_year" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Founded Year
              </label>
              <input
                id="cm_founded_year"
                name="founded_year"
                type="number"
                value={formData.founded_year}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
              {errors.founded_year && <p className="text-xs text-rose-600 mt-1">{errors.founded_year}</p>}
            </div>

            <div>
              <label htmlFor="cm_city" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                City
              </label>
              <input
                id="cm_city"
                name="city"
                type="text"
                value={formData.city}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_state" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                State / Province
              </label>
              <input
                id="cm_state"
                name="state"
                type="text"
                value={formData.state}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_country" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Country
              </label>
              <input
                id="cm_country"
                name="country"
                type="text"
                value={formData.country}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="cm_postal_code" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Postal / PIN Code
              </label>
              <input
                id="cm_postal_code"
                name="postal_code"
                type="text"
                value={formData.postal_code}
                onChange={handleChange}
                disabled={isView}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cm_address" className="block text-xs font-bold text-slate-600 uppercase mb-1">
              Address
            </label>
            <input
              id="cm_address"
              name="company_address"
              type="text"
              value={formData.company_address}
              onChange={handleChange}
              disabled={isView}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label htmlFor="cm_description" className="block text-xs font-bold text-slate-600 uppercase mb-1">
              Company Description
            </label>
            <textarea
              id="cm_description"
              name="description"
              rows={3}
              value={formData.description}
              onChange={handleChange}
              disabled={isView}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
            />
          </div>

          {!isView && (
            <div>
              <label htmlFor="cm_logo_file" className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Company Logo (JPG/PNG/WEBP, max 3MB)
              </label>
              <label
                htmlFor="cm_logo_file"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <FiUpload className="w-4 h-4" />
                <span>{logoFile ? logoFile.name : "Select Logo File"}</span>
              </label>
              <input
                id="cm_logo_file"
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={handleLogoChange}
                className="hidden"
              />
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {isView ? "Close" : "Cancel"}
            </button>
            {!isView && (
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-[#3730a3] hover:bg-[#2e288a] text-white text-xs font-bold disabled:opacity-50"
              >
                {saving ? "Saving..." : isCreate ? "Create Company" : "Save Changes"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

export default CompanyMasterModal;
