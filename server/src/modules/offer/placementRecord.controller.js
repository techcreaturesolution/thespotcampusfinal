import { StatusCodes } from "http-status-codes";
import {
  confirmPlacementRecord,
  createPlacementRecordFromOffer,
  getPlacementRecordById,
  getPlacementRecordHistory,
  getStudentPlacementOverview,
  listPlacementsDashboard,
  revokeOrCancelPlacementRecord,
} from "./placementRecord.service.js";
import {
  getPlacementVerificationHistory,
  getVerificationQueue,
  rejectPlacementVerification,
  requestPlacementCorrection,
  resubmitPlacementForVerification,
  revokePlacementVerification,
  verifyPlacement,
} from "./placementVerification.service.js";
import { PLACEMENT_RECORD_STATUS } from "../../utils/constants.js";

function buildActor(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

function handleError(res, error) {
  const status = error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  return res.status(status).json({
    msg: error.message || "Unexpected error",
    code: error.code || null,
  });
}

export async function createPlacementRecordHandler(req, res) {
  try {
    const offerId = req.params.offerId || req.body?.offer_id;
    const result = await createPlacementRecordFromOffer(
      offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(result.idempotent_replay ? StatusCodes.OK : StatusCodes.CREATED).json({
      msg: result.idempotent_replay ? "Placement record already exists" : "Placement record created",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function listPlacementsHandler(req, res) {
  try {
    const data = await listPlacementsDashboard(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentPlacementHandler(req, res) {
  try {
    const data = await getStudentPlacementOverview(buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getPlacementRecordHandler(req, res) {
  try {
    const placement_record = await getPlacementRecordById(req.params.id, buildActor(req));
    res.status(StatusCodes.OK).json({ placement_record });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getPlacementHistoryHandler(req, res) {
  try {
    const data = await getPlacementRecordHistory(req.params.id, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function verifyPlacementRecordHandler(req, res) {
  try {
    const result = await verifyPlacement(
      req.params.id,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({
      msg: result.idempotent_replay ? "Placement already verified" : "Placement record verified",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getVerificationQueueHandler(req, res) {
  try {
    const data = await getVerificationQueue(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function requestPlacementCorrectionHandler(req, res) {
  try {
    const placement_record = await requestPlacementCorrection(
      req.params.id,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Correction requested", placement_record });
  } catch (error) {
    handleError(res, error);
  }
}

export async function rejectPlacementVerificationHandler(req, res) {
  try {
    const placement_record = await rejectPlacementVerification(
      req.params.id,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Placement verification rejected", placement_record });
  } catch (error) {
    handleError(res, error);
  }
}

export async function resubmitVerificationHandler(req, res) {
  try {
    const placement_record = await resubmitPlacementForVerification(
      req.params.id,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Placement resubmitted for verification", placement_record });
  } catch (error) {
    handleError(res, error);
  }
}

export async function revokeVerificationHandler(req, res) {
  try {
    const placement_record = await revokePlacementVerification(
      req.params.id,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Placement verification revoked", placement_record });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getVerificationHistoryHandler(req, res) {
  try {
    const data = await getPlacementVerificationHistory(req.params.id, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function confirmPlacementRecordHandler(req, res) {
  try {
    const placement_record = await confirmPlacementRecord(
      req.params.id,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Placement record confirmed", placement_record });
  } catch (error) {
    handleError(res, error);
  }
}

export async function revokePlacementRecordHandler(req, res) {
  try {
    const placement_record = await revokeOrCancelPlacementRecord(
      req.params.id,
      PLACEMENT_RECORD_STATUS.REVOKED,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Placement record revoked", placement_record });
  } catch (error) {
    handleError(res, error);
  }
}

export async function cancelPlacementRecordHandler(req, res) {
  try {
    const placement_record = await revokeOrCancelPlacementRecord(
      req.params.id,
      PLACEMENT_RECORD_STATUS.CANCELLED,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Placement record cancelled", placement_record });
  } catch (error) {
    handleError(res, error);
  }
}
