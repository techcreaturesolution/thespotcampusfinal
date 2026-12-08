import mongoose from "mongoose";
import { tbl_student_readiness_history } from "./readiness.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "find") {
  if (!model || typeof model[method] !== "function") return false;
  if (model[method].name !== method) return true;
  return mongoose.connection.readyState === 1;
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

function resolveInstituteId(actor = {}, query = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const inst = query.institute_id || query.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && actor.role !== "Student" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

function assertStudentOrViewer(studentId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const targetId = actor.role === "Student" ? actor.userId : studentId;
  if (actor.role === "Student" && studentId && String(studentId) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own score history");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized score history access");
  }
  return toObjectId(targetId, "student_id");
}

export async function getScoreTimeline(studentId, query = {}, actor = {}) {
  const sId = assertStudentOrViewer(studentId, actor);
  const filter = {
    student_id: sId,
    snapshot_status: { $ne: "FAILED" },
    calculation_status: { $ne: "FAILED" },
    ...(actor.role !== "Student" && actor.role !== "Admin" && actor.instituteId
      ? { institute_id: toObjectId(actor.instituteId, "institute_id") }
      : {}),
  };

  if (query.from_date || query.to_date) {
    filter.calculated_at = {};
    if (query.from_date) filter.calculated_at.$gte = new Date(query.from_date);
    if (query.to_date) filter.calculated_at.$lte = new Date(query.to_date);
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));

  const records = isModelActive(tbl_student_readiness_history, "find")
    ? await resolveQuery(tbl_student_readiness_history.find(filter).sort({ calculated_at: -1 }))
    : [];

  const filtered = (records || []).filter((r) => {
    if (r.snapshot_status === "FAILED" || r.calculation_status === "FAILED") return false;
    if (query.from_date && new Date(r.calculated_at) < new Date(query.from_date)) return false;
    if (query.to_date && new Date(r.calculated_at) > new Date(query.to_date)) return false;
    return true;
  });

  const total = filtered.length;
  const paged = filtered.slice((page - 1) * limit, page * limit);

  return {
    student_id: sId,
    timeline: paged,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function getComponentWiseHistory(studentId, componentKey = null, actor = {}) {
  const sId = assertStudentOrViewer(studentId, actor);
  const records = isModelActive(tbl_student_readiness_history, "find")
    ? await resolveQuery(
        tbl_student_readiness_history
          .find({
            student_id: sId,
            snapshot_status: { $ne: "FAILED" },
            ...(actor.role !== "Student" && actor.role !== "Admin" && actor.instituteId
              ? { institute_id: toObjectId(actor.instituteId, "institute_id") }
              : {}),
          })
          .sort({ calculated_at: 1 }),
      )
    : [];

  const valid = (records || []).filter((r) => r.snapshot_status !== "FAILED" && r.calculation_status !== "FAILED");
  const byComponent = new Map();

  for (const snap of valid) {
    for (const cat of snap.category_breakdown || []) {
      if (componentKey && cat.key !== componentKey) continue;
      if (!byComponent.has(cat.key)) {
        byComponent.set(cat.key, { key: cat.key, name: cat.name, points: [] });
      }
      byComponent.get(cat.key).points.push({
        snapshot_id: snap._id || null,
        score: cat.score,
        weight: cat.weight,
        status: cat.status,
        config_version: snap.config_version || 1,
        calculated_at: snap.calculated_at,
      });
    }
  }

  const components = [...byComponent.values()].map((c) => {
    const scored = c.points.filter((p) => p.score !== null && p.score !== undefined);
    const prev = scored.length >= 2 ? scored[scored.length - 2].score : null;
    const curr = scored.length >= 1 ? scored[scored.length - 1].score : null;
    const diff = prev !== null && curr !== null ? Number((curr - prev).toFixed(2)) : 0;
    const pctChange = prev !== null && prev > 0 && curr !== null ? Number(((diff / prev) * 100).toFixed(2)) : null;
    return {
      key: c.key,
      name: c.name,
      previous_score: prev,
      current_score: curr,
      score_difference: diff,
      percentage_change: pctChange,
      points: c.points,
    };
  });

  return { student_id: sId, components };
}

export async function getSnapshotDetails(snapshotId, actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const snap = isModelActive(tbl_student_readiness_history, "findById")
    ? await resolveQuery(tbl_student_readiness_history.findById(toObjectId(snapshotId, "snapshotId")))
    : null;
  if (!snap) throw httpError(404, "Score snapshot not found");
  if (actor.role === "Student" && String(snap.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students can only view their own score snapshots");
  }
  if (actor.role !== "Student" && !VIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Unauthorized snapshot access");
  }
  if (actor.role !== "Student" && actor.role !== "Admin") {
    const actorInst = actor.instituteId || actor.collegeId || null;
    if (!actorInst || !snap.institute_id || String(snap.institute_id) !== String(actorInst)) {
      throw httpError(403, "Cross-institution snapshot access denied");
    }
  }
  return snap;
}

export async function compareTwoSnapshots(snapshotIdA, snapshotIdB, actor = {}) {
  const [snapA, snapB] = await Promise.all([
    getSnapshotDetails(snapshotIdA, actor),
    getSnapshotDetails(snapshotIdB, actor),
  ]);

  if (String(snapA.student_id) !== String(snapB.student_id)) {
    throw httpError(400, "Snapshots must belong to the same student for comparison");
  }

  const scoreA = snapA.overall_score ?? null;
  const scoreB = snapB.overall_score ?? null;
  const overallDelta =
    scoreA !== null && scoreB !== null ? Number((Number(scoreB) - Number(scoreA)).toFixed(2)) : null;
  const pctChange =
    scoreA !== null && Number(scoreA) > 0 && scoreB !== null
      ? Number(((overallDelta / Number(scoreA)) * 100).toFixed(2))
      : null;

  const mapA = new Map((snapA.category_breakdown || []).map((c) => [c.key, c]));
  const mapB = new Map((snapB.category_breakdown || []).map((c) => [c.key, c]));
  const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);

  const componentDiffs = [];
  for (const key of allKeys) {
    const a = mapA.get(key);
    const b = mapB.get(key);
    const sA = a?.score ?? null;
    const sB = b?.score ?? null;
    componentDiffs.push({
      key,
      name: b?.name || a?.name || key,
      score_a: sA,
      score_b: sB,
      difference: sA !== null && sB !== null ? Number((Number(sB) - Number(sA)).toFixed(2)) : null,
    });
  }

  return {
    student_id: snapA.student_id,
    snapshot_a: { _id: snapA._id, overall_score: scoreA, readiness_level: snapA.readiness_level, config_version: snapA.config_version, calculated_at: snapA.calculated_at },
    snapshot_b: { _id: snapB._id, overall_score: scoreB, readiness_level: snapB.readiness_level, config_version: snapB.config_version, calculated_at: snapB.calculated_at },
    overall_difference: overallDelta,
    percentage_change: pctChange,
    incompatible_config: Number(snapA.config_version || 1) !== Number(snapB.config_version || 1),
    coverage_difference: Number(((snapB.evidence_coverage_percentage || 0) - (snapA.evidence_coverage_percentage || 0)).toFixed(2)),
    component_differences: componentDiffs,
  };
}

export async function getInstituteHistoricalAnalytics(query = {}, actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized historical analytics access");
  }
  const instituteId = resolveInstituteId(actor, query);
  const filter = {
    snapshot_status: { $ne: "FAILED" },
    calculation_status: "CALCULATED",
    ...(instituteId ? { institute_id: instituteId } : {}),
  };

  const records = isModelActive(tbl_student_readiness_history, "find")
    ? await resolveQuery(tbl_student_readiness_history.find(filter).sort({ calculated_at: -1 }))
    : [];

  const valid = (records || []).filter((r) => r.snapshot_status !== "FAILED" && r.overall_score !== null);
  const latestByStudent = new Map();
  for (const r of valid) {
    const sid = String(r.student_id);
    if (!latestByStudent.has(sid)) latestByStudent.set(sid, r);
  }

  const latestList = [...latestByStudent.values()];
  const avgScore =
    latestList.length > 0
      ? Number((latestList.reduce((s, r) => s + Number(r.overall_score || 0), 0) / latestList.length).toFixed(2))
      : 0;
  const improvedCount = latestList.filter((r) => r.change_status === "IMPROVED").length;
  const declinedCount = latestList.filter((r) => r.change_status === "DECLINED").length;

  return {
    snapshots_analyzed: valid.length,
    students_tracked: latestList.length,
    average_readiness_score: avgScore,
    improved_students: improvedCount,
    declined_students: declinedCount,
  };
}
