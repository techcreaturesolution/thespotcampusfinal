import mongoose from "mongoose";
import tbl_college from "./college.model.js";
import tbl_degree from "../degree/degree.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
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

export const getAllColleges = async (req, res) => {
  try {
    let query = {};
    if (req.user && req.user.role === "University") {
      query.college_university_id = req.user.userId;
    }
    const colleges = await tbl_college.find(query).populate("college_university_id").sort("-createdAt");
    const collegesWithCounts = await Promise.all(
      colleges.map(async (c) => {
        const degreeCount = await tbl_degree.countDocuments({ college_id: c._id });
        const tpoCount = await tbl_tpo.countDocuments({ tpo_college_id: c._id });
        const collegeObj = c.toJSON();
        return {
          ...collegeObj,
          degreeCount,
          tpoCount,
        };
      })
    );
    res.status(StatusCodes.OK).json({ colleges: collegesWithCounts });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const createCollege = async (req, res) => {
  let uploadedPublicId = null;
  try {
    const { college_name, college_email, college_password } = req.body || {};
    if (!college_name || !college_email || !college_password) {
      await cleanupTempFile(req.file);
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: "college_name, college_email, and college_password are required" });
    }

    const normalizedEmail = String(college_email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid college_email format" });
    }

    if (String(college_password).length < 6) {
      await cleanupTempFile(req.file);
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "college_password must be at least 6 characters" });
    }

    const emailConflict = await isEmailExists(normalizedEmail);
    if (emailConflict) {
      await cleanupTempFile(req.file);
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: "Email is already registered on this platform" });
    }

    const hashedPassword = await hashPassword(String(college_password));

    const createData = {
      college_name: String(college_name).trim(),
      college_email: normalizedEmail,
      college_password: hashedPassword,
      role: "College",
      college_verified: COMPANY_VERIFICATION_STATUS.PENDING,
      college_status: STATUS.ACTIVE,
    };

    if (req.body.college_university_id) {
      const univId = String(req.body.college_university_id).trim();
      if (!mongoose.Types.ObjectId.isValid(univId)) {
        await cleanupTempFile(req.file);
        return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid college_university_id" });
      }
      createData.college_university_id = univId;
    }

    for (const field of ["college_code", "college_address", "college_contact", "college_website"]) {
      if (Object.prototype.hasOwnProperty.call(req.body, field) && req.body[field] !== undefined) {
        createData[field] = String(req.body[field]).trim();
      }
    }

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await cleanupTempFile(req.file);
      createData.college_logo = response.secure_url;
      createData.college_logoPublicID = response.public_id;
      uploadedPublicId = response.public_id;
    }

    const college = await tbl_college.create(createData);
    res.status(StatusCodes.CREATED).json({ msg: "College created", college });
  } catch (error) {
    await cleanupTempFile(req.file);
    if (uploadedPublicId) {
      await cloudinary.v2.uploader.destroy(uploadedPublicId).catch(() => {});
    }
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getCollege = async (req, res) => {
  try {
    const { id } = req.params;
    const college = await tbl_college.findById(id).populate("college_university_id");
    if (!college) throw new NotFoundError(`No college with id: ${id}`);
    res.status(StatusCodes.OK).json({ college });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const updateCollege = async (req, res) => {
  try {
    const { id } = req.params;

    // Verify authorization: College can only update their own profile, or Admin
    if (req.user.role === "College" && req.user.userId !== id) {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot modify another college's profile" });
    } else if (req.user.role !== "College" && req.user.role !== "Admin") {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
    }

    const existingCollege = await tbl_college.findById(id);
    if (!existingCollege) throw new NotFoundError(`No college with id: ${id}`);

    let oldPublicId = existingCollege.college_logoPublicID;

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await fs.unlink(req.file.path);
      req.body.college_logo = response.secure_url;
      req.body.college_logoPublicID = response.public_id;
    }

    const updatedCollege = await tbl_college.findByIdAndUpdate(id, req.body, { new: true });

    if (req.file && oldPublicId) {
      await cloudinary.v2.uploader.destroy(oldPublicId);
    }

    res.status(StatusCodes.OK).json({ msg: "College modified", college: updatedCollege });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const deleteCollege = async (req, res) => {
  try {
    const { id } = req.params;
    const removedCollege = await tbl_college.findByIdAndDelete(id);
    if (!removedCollege) throw new NotFoundError(`No college with id: ${id}`);
    res.status(StatusCodes.OK).json({ msg: "College deleted", college: removedCollege });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const updateStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.params;

    const existingCollege = await tbl_college.findById(id);
    if (!existingCollege) throw new NotFoundError(`No college with id: ${id}`);

    const isUniversity = req.user?.canonicalRole === "University Admin" || req.user?.role === "University";
    if (isUniversity && String(existingCollege.college_university_id) !== String(req.user.userId)) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Cannot modify status of a college outside your university" });
    }

    const updatedCollege = await tbl_college.findByIdAndUpdate(
      id,
      { college_verified: status },
      { new: true }
    );

    res.status(StatusCodes.OK).json({ msg: "College status modified", college: updatedCollege });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getMyColleges = async (req, res) => {
  try {
    const universityId = req.user.userId;
    const colleges = await tbl_college
      .find({ college_university_id: universityId })
      .sort("-createdAt");
    res.status(StatusCodes.OK).json({ colleges });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};
