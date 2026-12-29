import tbl_tpo from "./tpo.model.js";
import tbl_college from "../college/college.model.js";
import { StatusCodes } from "http-status-codes";
import { NotFoundError, UnauthorizedError } from "../../errors/customErrors.js";
import { hashPassword } from "../../utils/passwordUtils.js";
import { isEmailExists } from "../../utils/emailCheck.js";
import cloudinary from "cloudinary";
import { promises as fs } from "fs";

export const getAllTPOs = async (req, res) => {
  try {
    let query = {};
    const role = req.user?.role;
    if (role === "College") {
      query.tpo_college_id = req.user.userId;
    } else if (role === "University") {
      const colleges = await tbl_college.find({ college_university_id: req.user.userId }).select("_id");
      const collegeIds = colleges.map((c) => c._id);
      query.tpo_college_id = { $in: collegeIds };
    } else if (role !== "Admin") {
      throw new UnauthorizedError("Unauthorized to list TPOs");
    }
    const tpos = await tbl_tpo
      .find(query)
      .populate({
        path: "tpo_college_id",
        populate: {
          path: "college_university_id",
        },
      })
      .populate("tpo_degree_id")
      .sort("-createdAt");
    res.status(StatusCodes.OK).json({ tpos });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const createTPO = async (req, res) => {
  try {
    const role = req.user?.role;
    if (role === "College") {
      req.body.tpo_college_id = req.user.userId;
    } else if (role === "University") {
      const college = await tbl_college.findOne({
        _id: req.body.tpo_college_id,
        college_university_id: req.user.userId,
      }).select("_id");
      if (!college) {
        throw new UnauthorizedError("Cannot create TPO for a college outside your university");
      }
    } else if (role !== "Admin") {
      throw new UnauthorizedError("Unauthorized to create TPO");
    }

    const emailConflict = await isEmailExists(req.body.tpo_email);
    if (emailConflict) {
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: "Email is already registered on this platform" });
    }

    const hashedPassword = await hashPassword(req.body.tpo_password);
    req.body.tpo_password = hashedPassword;

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await fs.unlink(req.file.path);
      req.body.tpo_image = response.secure_url;
      req.body.tpo_imagePublicID = response.public_id;
    }

    await tbl_tpo.create(req.body);
    res.status(StatusCodes.CREATED).json({ msg: "TPO created" });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getTPO = async (req, res) => {
  try {
    const { id } = req.params;
    const tpo = await tbl_tpo
      .findById(id)
      .populate({
        path: "tpo_college_id",
        populate: {
          path: "college_university_id",
        },
      })
      .populate("tpo_degree_id");
    if (!tpo) throw new NotFoundError(`No TPO with id: ${id}`);

    const role = req.user?.role;
    if (role === "TPO" && String(tpo._id) !== String(req.user.userId)) {
      throw new UnauthorizedError("Cannot view another TPO record");
    } else if (role === "College" && String(tpo.tpo_college_id?._id || tpo.tpo_college_id) !== String(req.user.userId)) {
      throw new UnauthorizedError("Cannot view TPO outside your college");
    } else if (role === "University") {
      const owned = await tbl_college.exists({
        _id: tpo.tpo_college_id?._id || tpo.tpo_college_id,
        college_university_id: req.user.userId,
      });
      if (!owned) throw new UnauthorizedError("Cannot view TPO outside your university");
    } else if (!["Admin", "TPO", "College", "University"].includes(role)) {
      throw new UnauthorizedError("Unauthorized to view TPO");
    }

    res.status(StatusCodes.OK).json({ tpo });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const updateTPO = async (req, res) => {
  try {
    const { id } = req.params;
    const existingTPO = await tbl_tpo.findById(id);
    if (!existingTPO) throw new NotFoundError(`No TPO with id: ${id}`);

    const role = req.user?.role;
    if (role === "College" && String(existingTPO.tpo_college_id) !== String(req.user.userId)) {
      throw new UnauthorizedError("Cannot modify TPO outside your college");
    } else if (role === "University") {
      const owned = await tbl_college.exists({
        _id: existingTPO.tpo_college_id,
        college_university_id: req.user.userId,
      });
      if (!owned) throw new UnauthorizedError("Cannot modify TPO outside your university");
    } else if (role !== "Admin") {
      throw new UnauthorizedError("Unauthorized to modify TPO");
    }

    let oldPublicId = existingTPO.tpo_imagePublicID;

    if (req.file) {
      const response = await cloudinary.v2.uploader.upload(req.file.path);
      await fs.unlink(req.file.path);
      req.body.tpo_image = response.secure_url;
      req.body.tpo_imagePublicID = response.public_id;
    }

    if (req.body.tpo_password) {
      req.body.tpo_password = await hashPassword(req.body.tpo_password);
    } else {
      delete req.body.tpo_password;
    }

    const updatedTPO = await tbl_tpo.findByIdAndUpdate(id, req.body, { new: true });

    if (req.file && oldPublicId) {
      await cloudinary.v2.uploader.destroy(oldPublicId);
    }

    res.status(StatusCodes.OK).json({ msg: "TPO modified", tpo: updatedTPO });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const deleteTPO = async (req, res) => {
  try {
    const { id } = req.params;
    const existingTPO = await tbl_tpo.findById(id);
    if (!existingTPO) throw new NotFoundError(`No TPO with id: ${id}`);

    const role = req.user?.role;
    if (role === "College" && String(existingTPO.tpo_college_id) !== String(req.user.userId)) {
      throw new UnauthorizedError("Cannot delete TPO outside your college");
    } else if (role === "University") {
      const owned = await tbl_college.exists({
        _id: existingTPO.tpo_college_id,
        college_university_id: req.user.userId,
      });
      if (!owned) throw new UnauthorizedError("Cannot delete TPO outside your university");
    } else if (role !== "Admin") {
      throw new UnauthorizedError("Unauthorized to delete TPO");
    }

    const removedTPO = await tbl_tpo.findByIdAndDelete(id);
    res.status(StatusCodes.OK).json({ msg: "TPO deleted", tpo: removedTPO });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};
