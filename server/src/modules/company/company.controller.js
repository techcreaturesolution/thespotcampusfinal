import mongoose from "mongoose";
import tbl_company from "./company.model.js";
import tbl_job from "../job/job.model.js";
import tbl_application from "../application/application.model.js";
import tbl_interview from "../interview/interview.model.js";
import tbl_candidate_round from "../interview/round.model.js";
import tbl_exam from "../exam/exam.model.js";
import { StatusCodes } from "http-status-codes";
import {
  STATUS,
  COMPANY_VERIFICATION_STATUS,
  normalizeCompanyVerificationStatus,
} from "../../utils/constants.js";
import { hashPassword } from "../../utils/passwordUtils.js";
import { isEmailExists } from "../../utils/emailCheck.js";
import cloudinary from "cloudinary";
import { promises as fs } from "fs";

const COMPANY_EDITABLE_FIELDS = [
  "company_name",
  "company_address",
  "company_contact",
  "company_website",
];

const ALLOWED_VERIFICATION_STATUSES = Object.values(COMPANY_VERIFICATION_STATUS);
const ALLOWED_COMPANY_STATUSES = [STATUS.ACTIVE, STATUS.DEACTIVE, "Active", "Inactive", "Suspended"];

async function cleanupTempFile(file) {
  if (file?.path) {
    await fs.unlink(file.path).catch(() => {});
  }
}

export const getAllCompanys = async (req, res) => {
  try {
    const companys = await tbl_company.find({}).sort("-createdAt");
    res.status(StatusCodes.OK).json({ companys });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ msg: error.message, error: error.message });
  }
};

export const createCompany = async (req, res) => {
  let uploadedPublicId = null;
  try {
    const { company_name, company_email, company_password } = req.body || {};
    if (!company_name || !company_email || !company_password) {
      await cleanupTempFile(req.file);
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: "company_name, company_email, and company_password are required" });
    }

    const normalizedEmail = String(company_email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid company_email format" });
    }

    if (String(company_password).length < 6) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "company_password must be at least 6 characters" });
    }

    const emailConflict = await isEmailExists(normalizedEmail);
    if (emailConflict) {
      await cleanupTempFile(req.file);
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: "Email is already registered on this platform" });
    }

    const hashedPassword = await hashPassword(String(company_password));

    const createData = {
      company_name: String(company_name).trim(),
      company_email: normalizedEmail,
      company_password: hashedPassword,
      role: "Company",
      company_verified: COMPANY_VERIFICATION_STATUS.PENDING,
      company_status: STATUS.ACTIVE,
    };

    for (const field of ["company_address", "company_contact", "company_website"]) {
      if (Object.prototype.hasOwnProperty.call(req.body, field) && req.body[field] !== undefined) {
        createData[field] = String(req.body[field]).trim();
      }
    }

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await cleanupTempFile(req.file);
      createData.company_logo = response.secure_url;
      createData.company_logoPublicID = response.public_id;
      uploadedPublicId = response.public_id;
    }

    const company = await tbl_company.create(createData);
    res.status(StatusCodes.CREATED).json({ msg: "Company created", company });
  } catch (error) {
    await cleanupTempFile(req.file);
    if (uploadedPublicId) {
      await cloudinary.v2.uploader.destroy(uploadedPublicId).catch(() => {});
    }
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ msg: error.message, error: error.message });
  }
};

export const getCompany = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid company ID" });
    }
    if (req.user.role === "Company" && req.user.userId !== id) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Access denied: cannot view another company's profile" });
    }
    if (req.user.role !== "Company" && req.user.role !== "Admin") {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Access denied" });
    }

    const company = await tbl_company.findById(id);
    if (!company) {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: `No company with id : ${id}` });
    }
    res.status(StatusCodes.OK).json({ company });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ msg: error.message, error: error.message });
  }
};

export const updateCompany = async (req, res) => {
  let newUploadedPublicId = null;
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid company ID" });
    }

    if (req.user.role === "Company" && req.user.userId !== id) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Access denied: cannot modify another company's profile" });
    } else if (req.user.role !== "Company" && req.user.role !== "Admin") {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Access denied" });
    }

    const existingCompany = await tbl_company.findById(id);
    if (!existingCompany) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.NOT_FOUND).json({ msg: `No company with id: ${id}` });
    }

    const updateData = {};
    for (const field of COMPANY_EDITABLE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(req.body || {}, field) && req.body[field] !== undefined) {
        if (typeof req.body[field] !== "string") {
          await cleanupTempFile(req.file);
          return res.status(StatusCodes.BAD_REQUEST).json({ msg: `${field} must be a string` });
        }
        updateData[field] = req.body[field].trim();
      }
    }

    if (req.user.role === "Admin") {
      if (req.body?.company_verified !== undefined) {
        const canonicalVerified = normalizeCompanyVerificationStatus(req.body.company_verified);
        if (!ALLOWED_VERIFICATION_STATUSES.includes(canonicalVerified)) {
          await cleanupTempFile(req.file);
          return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid company_verified value" });
        }
        updateData.company_verified = canonicalVerified;
      }
      if (req.body?.company_status !== undefined) {
        if (!ALLOWED_COMPANY_STATUSES.includes(req.body.company_status)) {
          await cleanupTempFile(req.file);
          return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid company_status value" });
        }
        updateData.company_status = req.body.company_status;
      }
    }

    const oldPublicId = existingCompany.company_logoPublicID;

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await cleanupTempFile(req.file);
      updateData.company_logo = response.secure_url;
      updateData.company_logoPublicID = response.public_id;
      newUploadedPublicId = response.public_id;
    }

    const updatedCompany = await tbl_company.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    );

    if (req.file && oldPublicId) {
      await cloudinary.v2.uploader.destroy(oldPublicId).catch(() => {});
    }

    res.status(StatusCodes.OK).json({ msg: "Company modified", company: updatedCompany });
  } catch (error) {
    await cleanupTempFile(req.file);
    if (newUploadedPublicId) {
      await cloudinary.v2.uploader.destroy(newUploadedPublicId).catch(() => {});
    }
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ msg: error.message, error: error.message });
  }
};

async function runCascadeDelete(id, sessionOpt = {}) {
  const jobs = await tbl_job.find({ job_company_id: id }, null, sessionOpt);
  const jobIds = jobs.map((job) => job._id);

  const interviewFilter = jobIds.length > 0 ? { $or: [{ company_id: id }, { job_id: { $in: jobIds } }] } : { company_id: id };
  const examFilter = jobIds.length > 0 ? { $or: [{ company_id: id }, { job_id: { $in: jobIds } }] } : { company_id: id };

  // Delete dependent recruitment records BEFORE removing tbl_company
  await tbl_interview.deleteMany(interviewFilter, sessionOpt);
  if (jobIds.length > 0) {
    await tbl_candidate_round.deleteMany({ job_id: { $in: jobIds } }, sessionOpt);
    await tbl_application.deleteMany({ job_id: { $in: jobIds } }, sessionOpt);
  }
  await tbl_exam.deleteMany(examFilter, sessionOpt);
  await tbl_job.deleteMany({ job_company_id: id }, sessionOpt);

  return tbl_company.findByIdAndDelete(id, sessionOpt);
}

export const deleteCompany = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid company ID" });
    }

    const existingCompany = await tbl_company.findById(id);
    if (!existingCompany) {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: `No company with id : ${id}` });
    }

    let removedCompany = null;
    let usedTransaction = false;

    if (typeof mongoose.startSession === "function" && mongoose.connection?.readyState === 1) {
      const session = await mongoose.startSession();
      try {
        session.startTransaction();
        removedCompany = await runCascadeDelete(id, { session });
        await session.commitTransaction();
        usedTransaction = true;
      } catch (txErr) {
        await session.abortTransaction().catch(() => {});
        const msg = String(txErr?.message || "");
        if (!msg.includes("replica set") && !msg.includes("mongos")) {
          throw txErr;
        }
      } finally {
        await session.endSession().catch(() => {});
      }
    }

    if (!usedTransaction) {
      // Safe staged deletion: dependent records removed before tbl_company
      removedCompany = await runCascadeDelete(id);
    }

    // External storage cleanup is non-fatal and runs only after DB deletion succeeds
    let storageWarning = null;
    if (removedCompany?.company_logoPublicID) {
      try {
        await cloudinary.v2.uploader.destroy(removedCompany.company_logoPublicID);
      } catch (cloudErr) {
        storageWarning = cloudErr.message;
      }
    }

    res.status(StatusCodes.OK).json({
      msg: "Company and associated data deleted",
      company: removedCompany,
      ...(storageWarning ? { storageWarning } : {}),
    });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ msg: error.message, error: error.message });
  }
};

export const updateStatus = async (req, res) => {
  try {
    const { id, status } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid company ID" });
    }

    const canonicalStatus = normalizeCompanyVerificationStatus(status);
    if (!ALLOWED_VERIFICATION_STATUSES.includes(canonicalStatus)) {
      return res.status(StatusCodes.BAD_REQUEST).json({
        msg: "Invalid verification status. Allowed: Pending, Approved, Rejected",
      });
    }

    const updatedCompany = await tbl_company.findByIdAndUpdate(
      id,
      { $set: { company_verified: canonicalStatus } },
      { new: true }
    );
    if (!updatedCompany) {
      return res.status(StatusCodes.NOT_FOUND).json({ msg: `No company with id: ${id}` });
    }

    res.status(StatusCodes.OK).json({ msg: "Company status modified", company: updatedCompany });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ msg: error.message, error: error.message });
  }
};
