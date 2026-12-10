import tbl_university from "./university.model.js";
import tbl_college from "../college/college.model.js";
import { StatusCodes } from "http-status-codes";
import { NotFoundError } from "../../errors/customErrors.js";
import { STATUS, COMPANY_VERIFICATION_STATUS } from "../../utils/constants.js";
import { hashPassword } from "../../utils/passwordUtils.js";
import { isEmailExists } from "../../utils/emailCheck.js";
import cloudinary from "cloudinary";
import { promises as fs } from "fs";

async function cleanupTempFile(file) {
  if (file?.path) {
    await fs.unlink(file.path).catch(() => {});
  }
}

export const getAllUniversitys = async (req, res) => {
  try {
    const universities = await tbl_university.find({}).sort("-createdAt");
    const universitiesWithCount = await Promise.all(
      universities.map(async (u) => {
        const collegeCount = await tbl_college.countDocuments({ college_university_id: u._id });
        const universityObj = u.toJSON();
        return {
          ...universityObj,
          collegeCount,
        };
      })
    );
    res.status(StatusCodes.OK).json({ universitys: universitiesWithCount });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const createUniversity = async (req, res) => {
  let uploadedPublicId = null;
  try {
    const { university_name, university_email, university_password } = req.body || {};
    if (!university_name || !university_email || !university_password) {
      await cleanupTempFile(req.file);
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: "university_name, university_email, and university_password are required" });
    }

    const normalizedEmail = String(university_email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid university_email format" });
    }

    if (String(university_password).length < 6) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "university_password must be at least 6 characters" });
    }

    const emailConflict = await isEmailExists(normalizedEmail);
    if (emailConflict) {
      await cleanupTempFile(req.file);
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: "Email is already registered on this platform" });
    }

    const hashedPassword = await hashPassword(String(university_password));

    const createData = {
      university_name: String(university_name).trim(),
      university_email: normalizedEmail,
      university_password: hashedPassword,
      role: "University",
      university_verified: COMPANY_VERIFICATION_STATUS.PENDING,
      university_status: STATUS.ACTIVE,
    };

    for (const field of [
      "university_establishment",
      "university_address",
      "university_contact_no",
      "university_website",
    ]) {
      if (Object.prototype.hasOwnProperty.call(req.body, field) && req.body[field] !== undefined) {
        createData[field] = String(req.body[field]).trim();
      }
    }

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await cleanupTempFile(req.file);
      createData.university_logo = response.secure_url;
      createData.university_logoPublicID = response.public_id;
      uploadedPublicId = response.public_id;
    }

    const university = await tbl_university.create(createData);
    res.status(StatusCodes.CREATED).json({ msg: "University created", university });
  } catch (error) {
    await cleanupTempFile(req.file);
    if (uploadedPublicId) {
      await cloudinary.v2.uploader.destroy(uploadedPublicId).catch(() => {});
    }
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getUniversity = async (req, res) => {
  try {
    const { id } = req.params;
    const university = await tbl_university.findById(id);
    if (!university) throw new NotFoundError(`No university with id: ${id}`);
    res.status(StatusCodes.OK).json({ university });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const updateUniversity = async (req, res) => {
  try {
    const { id } = req.params;
    const existingUniversity = await tbl_university.findById(id);
    if (!existingUniversity) throw new NotFoundError(`No university with id: ${id}`);

    let oldPublicId = existingUniversity.university_logoPublicID;

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await fs.unlink(req.file.path);
      req.body.university_logo = response.secure_url;
      req.body.university_logoPublicID = response.public_id;
    }

    const updatedUniversity = await tbl_university.findByIdAndUpdate(id, req.body, { new: true });

    if (req.file && oldPublicId) {
      await cloudinary.v2.uploader.destroy(oldPublicId);
    }

    res.status(StatusCodes.OK).json({ msg: "University modified", university: updatedUniversity });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const deleteUniversity = async (req, res) => {
  try {
    const { id } = req.params;
    const removedUniversity = await tbl_university.findByIdAndDelete(id);
    if (!removedUniversity) throw new NotFoundError(`No university with id: ${id}`);
    res.status(StatusCodes.OK).json({ msg: "University deleted", university: removedUniversity });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const updateStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.params;

    const updatedUniversity = await tbl_university.findByIdAndUpdate(
      id,
      { university_verified: status },
      { new: true }
    );
    if (!updatedUniversity) throw new NotFoundError(`No university with id: ${id}`);

    res.status(StatusCodes.OK).json({ msg: "University status modified", university: updatedUniversity });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};
