import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import mongoose from "mongoose";
import InstitutionSettings from "./institutionSettings.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { CANONICAL_ROLES, normalizeRole } from "../../rbac/roleRegistry.js";

const router = Router();
const SETTINGS_ROLES = ["Admin", "College", "TPO", "University"];

async function resolveSettingsScope(user) {
  const canonical = normalizeRole(user?.canonicalRole || user?.role);
  if (canonical === CANONICAL_ROLES.SUPER_ADMIN) {
    return { institute_id: null, scope_type: "GLOBAL" };
  }
  if (canonical === CANONICAL_ROLES.COLLEGE_ADMIN) {
    return { institute_id: new mongoose.Types.ObjectId(user.userId), scope_type: "COLLEGE" };
  }
  if (canonical === CANONICAL_ROLES.UNIVERSITY_ADMIN) {
    return { institute_id: new mongoose.Types.ObjectId(user.userId), scope_type: "UNIVERSITY" };
  }
  if (canonical === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER) {
    const tpo = await tbl_tpo.findById(user.userId).select("tpo_college_id").lean();
    if (!tpo?.tpo_college_id) return null;
    return { institute_id: new mongoose.Types.ObjectId(tpo.tpo_college_id), scope_type: "COLLEGE" };
  }
  return null;
}

router.get("/", authorizePermissions(...SETTINGS_ROLES), async (req, res) => {
  try {
    const scope = await resolveSettingsScope(req.user);
    if (!scope) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unable to resolve institution scope" });
    }
    const existing = await InstitutionSettings.findOne({ institute_id: scope.institute_id }).lean();
    return res.status(StatusCodes.OK).json({
      settings: existing || {
        institute_id: scope.institute_id,
        scope_type: scope.scope_type,
        placement_cycle_year: "2026-2027",
        allow_student_self_registration: true,
        require_tpo_verification_for_students: true,
        max_active_applications_per_student: 10,
        default_min_cgpa: 0,
        auto_notify_eligible_students: true,
        support_email: "",
        placement_cell_contact: "",
      },
    });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

router.put("/", authorizePermissions(...SETTINGS_ROLES), async (req, res) => {
  try {
    const scope = await resolveSettingsScope(req.user);
    if (!scope) {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unable to resolve institution scope" });
    }
    const body = req.body || {};
    const update = {
      scope_type: scope.scope_type,
      updated_by: mongoose.Types.ObjectId.isValid(req.user.userId)
        ? new mongoose.Types.ObjectId(req.user.userId)
        : null,
    };
    if (body.placement_cycle_year !== undefined) {
      update.placement_cycle_year = String(body.placement_cycle_year).trim().slice(0, 32);
    }
    if (body.allow_student_self_registration !== undefined) {
      update.allow_student_self_registration = Boolean(body.allow_student_self_registration);
    }
    if (body.require_tpo_verification_for_students !== undefined) {
      update.require_tpo_verification_for_students = Boolean(body.require_tpo_verification_for_students);
    }
    if (body.max_active_applications_per_student !== undefined) {
      update.max_active_applications_per_student = Math.min(
        100,
        Math.max(1, Number(body.max_active_applications_per_student) || 10),
      );
    }
    if (body.default_min_cgpa !== undefined) {
      update.default_min_cgpa = Math.min(10, Math.max(0, Number(body.default_min_cgpa) || 0));
    }
    if (body.auto_notify_eligible_students !== undefined) {
      update.auto_notify_eligible_students = Boolean(body.auto_notify_eligible_students);
    }
    if (body.support_email !== undefined) {
      update.support_email = String(body.support_email).trim().slice(0, 120);
    }
    if (body.placement_cell_contact !== undefined) {
      update.placement_cell_contact = String(body.placement_cell_contact).trim().slice(0, 60);
    }

    const settings = await InstitutionSettings.findOneAndUpdate(
      { institute_id: scope.institute_id },
      { $set: update, $setOnInsert: { institute_id: scope.institute_id } },
      { upsert: true, new: true },
    ).lean();

    return res.status(StatusCodes.OK).json({ msg: "Institution settings saved", settings });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

export default router;
