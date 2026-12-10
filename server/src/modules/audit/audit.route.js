import { Router } from "express";
import { StatusCodes } from "http-status-codes";
import mongoose from "mongoose";
import tbl_audit_log from "./auditLog.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_college from "../college/college.model.js";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { CANONICAL_ROLES, normalizeRole } from "../../rbac/roleRegistry.js";

const router = Router();
const AUDIT_VIEWER_ROLES = ["Admin", "College", "TPO", "University"];

router.get("/", authorizePermissions(...AUDIT_VIEWER_ROLES), async (req, res) => {
  try {
    const canonical = normalizeRole(req.user?.canonicalRole || req.user?.role);
    const { action, actor_role, event_category, search, page = 1, limit = 25 } = req.query || {};
    const filter = {};

    if (canonical === CANONICAL_ROLES.COLLEGE_ADMIN) {
      const id = new mongoose.Types.ObjectId(req.user.userId);
      filter.$or = [{ college_id: id }, { institute_id: id }];
    } else if (canonical === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER) {
      const tpo = await tbl_tpo.findById(req.user.userId).select("tpo_college_id").lean();
      if (!tpo?.tpo_college_id) {
        return res.status(StatusCodes.OK).json({ logs: [], total: 0, page: 1, totalPages: 0 });
      }
      const id = new mongoose.Types.ObjectId(tpo.tpo_college_id);
      filter.$or = [{ college_id: id }, { institute_id: id }];
    } else if (canonical === CANONICAL_ROLES.UNIVERSITY_ADMIN) {
      const univId = new mongoose.Types.ObjectId(req.user.userId);
      const colleges = await tbl_college.find({ college_university_id: univId }).select("_id").lean();
      const collegeIds = colleges.map((c) => c._id);
      filter.$or = [
        { university_id: univId },
        { college_id: { $in: collegeIds } },
        { institute_id: { $in: collegeIds } },
      ];
    }

    if (action) filter.action = { $regex: String(action).trim(), $options: "i" };
    if (actor_role) filter.actor_role = String(actor_role).trim();
    if (event_category) filter.event_category = String(event_category).trim();
    if (search) {
      const rx = { $regex: String(search).trim(), $options: "i" };
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ action: rx }, { target_model: rx }, { actor_role: rx }] },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
    const skip = (pageNum - 1) * limitNum;

    const [logs, total] = await Promise.all([
      tbl_audit_log.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
      tbl_audit_log.countDocuments(filter),
    ]);

    return res.status(StatusCodes.OK).json({
      logs,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
    });
  } catch (error) {
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
});

export default router;
