import { StatusCodes } from "http-status-codes";
import {
  createOffer,
  getOfferById,
  listOffers,
  updateOfferDraft,
} from "./offer.service.js";
import {
  getOfferPackage,
  reorderOfferPackageComponents,
  upsertOfferPackage,
} from "./offerPackage.service.js";
import {
  approveOfferLetter,
  createOfferLetterTemplate,
  downloadOfferLetter,
  generateOfferLetter,
  getOfferLetter,
  getOfferLetterVersions,
  issueOfferLetter,
  listOfferLetterTemplates,
  previewOfferLetter,
  respondToOfferLetter,
  submitOfferLetterForApproval,
  withdrawOrCancelOfferLetter,
} from "./offerLetter.service.js";
import {
  acceptOffer,
  declineOffer,
  getOfferResponse,
  reopenOfferResponse,
} from "./offerResponse.service.js";
import {
  compareStudentOffers,
  getManagerStudentOffers,
  getStudentOfferDetail,
  getStudentOffersPortfolio,
  getTpoMultipleOffersDashboard,
  resolveMultipleAcceptedOffersConflict,
} from "./multipleOffers.service.js";
import {
  createJoiningStatus,
  getJoiningStatusByOffer,
  getJoiningStatusHistory,
  getStudentJoiningOverview,
  listJoiningStatusesDashboard,
  reportStudentJoining,
  updateJoiningStatus,
  verifyJoiningStatus,
} from "./joiningStatus.service.js";
import {
  getOfferHistory,
  listInstituteOfferHistory,
} from "./offerHistory.service.js";

function buildActor(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || req.user?.college_id || null,
    companyId: req.user?.companyId || req.user?.company_id || null,
  };
}

function handleError(res, error) {
  const status = error?.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  return res.status(status).json({
    error: error?.message || "Offer operation failed",
    msg: error?.message,
    ...(error?.code ? { code: error.code } : {}),
  });
}

export async function createOfferHandler(req, res) {
  try {
    const result = await createOffer(req.body || {}, buildActor(req));
    res.status(result.idempotent_replay ? StatusCodes.OK : StatusCodes.CREATED).json({
      msg: result.idempotent_replay
        ? "Offer retrieved (idempotent replay)"
        : "Offer created successfully",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function updateOfferDraftHandler(req, res) {
  try {
    const offer = await updateOfferDraft(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Offer draft updated", offer });
  } catch (error) {
    handleError(res, error);
  }
}

export async function listOffersHandler(req, res) {
  try {
    const result = await listOffers(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getOfferByIdHandler(req, res) {
  try {
    const offer = await getOfferById(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json({ offer });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getOfferPackageHandler(req, res) {
  try {
    const result = await getOfferPackage(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleError(res, error);
  }
}

export async function upsertOfferPackageHandler(req, res) {
  try {
    const result = await upsertOfferPackage(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Package breakdown saved", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reorderOfferPackageHandler(req, res) {
  try {
    const result = await reorderOfferPackageComponents(
      req.params.offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Package components reordered", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function createOfferLetterTemplateHandler(req, res) {
  try {
    const template = await createOfferLetterTemplate(req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Offer letter template created", template });
  } catch (error) {
    handleError(res, error);
  }
}

export async function listOfferLetterTemplatesHandler(req, res) {
  try {
    const templates = await listOfferLetterTemplates(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ templates });
  } catch (error) {
    handleError(res, error);
  }
}

export async function previewOfferLetterHandler(req, res) {
  try {
    const preview = await previewOfferLetter(req.params.offerId, req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(preview);
  } catch (error) {
    handleError(res, error);
  }
}

export async function generateOfferLetterHandler(req, res) {
  try {
    const letter = await generateOfferLetter(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Offer letter generated", letter });
  } catch (error) {
    handleError(res, error);
  }
}

export async function submitOfferLetterHandler(req, res) {
  try {
    const letter = await submitOfferLetterForApproval(
      req.params.offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Offer letter submitted for approval", letter });
  } catch (error) {
    handleError(res, error);
  }
}

export async function approveOfferLetterHandler(req, res) {
  try {
    const letter = await approveOfferLetter(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Offer letter approved", letter });
  } catch (error) {
    handleError(res, error);
  }
}

export async function issueOfferLetterHandler(req, res) {
  try {
    const result = await issueOfferLetter(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      msg: result.idempotent_replay ? "Offer letter already issued" : "Offer letter issued",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getOfferLetterHandler(req, res) {
  try {
    const letter = await getOfferLetter(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json({ letter });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getOfferLetterVersionsHandler(req, res) {
  try {
    const versions = await getOfferLetterVersions(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json({ versions });
  } catch (error) {
    handleError(res, error);
  }
}

export async function downloadOfferLetterHandler(req, res) {
  try {
    const { fileName, mimeType, buffer } = await downloadOfferLetter(
      req.params.letterId,
      buildActor(req),
    );
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.status(StatusCodes.OK).send(buffer);
  } catch (error) {
    handleError(res, error);
  }
}

export async function respondToOfferLetterHandler(req, res) {
  try {
    const result = await respondToOfferLetter(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Offer response recorded", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function withdrawOfferLetterHandler(req, res) {
  try {
    const result = await withdrawOrCancelOfferLetter(
      req.params.offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Offer status updated", ...result });
  } catch (error) {
    handleError(res, error);
  }
}

export async function acceptOfferHandler(req, res) {
  try {
    const result = await acceptOffer(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      msg: result.idempotent_replay ? "Offer already accepted" : "Offer accepted successfully",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function declineOfferHandler(req, res) {
  try {
    const result = await declineOffer(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({
      msg: result.idempotent_replay ? "Offer already declined" : "Offer declined",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getOfferResponseHandler(req, res) {
  try {
    const response = await getOfferResponse(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json({ response });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reopenOfferResponseHandler(req, res) {
  try {
    const offer = await reopenOfferResponse(req.params.offerId, req.body || {}, buildActor(req));
    res.status(StatusCodes.OK).json({ msg: "Offer response reopened", offer });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentOffersPortfolioHandler(req, res) {
  try {
    const data = await getStudentOffersPortfolio(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentOfferDetailHandler(req, res) {
  try {
    const data = await getStudentOfferDetail(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function compareStudentOffersHandler(req, res) {
  try {
    const rawIds = req.body?.offer_ids || req.query?.offer_ids || req.query?.ids;
    const data = await compareStudentOffers(rawIds, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getTpoMultipleOffersHandler(req, res) {
  try {
    const data = await getTpoMultipleOffersDashboard(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getManagerStudentOffersHandler(req, res) {
  try {
    const data = await getManagerStudentOffers(
      req.params.studentId,
      req.query || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function resolveOfferConflictHandler(req, res) {
  try {
    const data = await resolveMultipleAcceptedOffersConflict(
      req.params.studentId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({
      msg: "Accepted offer conflict resolved",
      ...data,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function createJoiningStatusHandler(req, res) {
  try {
    const joining_status = await createJoiningStatus(
      req.params.offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.CREATED).json({ msg: "Joining status created", joining_status });
  } catch (error) {
    handleError(res, error);
  }
}

export async function updateJoiningStatusHandler(req, res) {
  try {
    const result = await updateJoiningStatus(
      req.params.offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({
      msg: result.idempotent_replay ? "Joining status already up to date" : "Joining status updated",
      ...result,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function getJoiningStatusHandler(req, res) {
  try {
    const data = await getJoiningStatusByOffer(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getJoiningStatusHistoryHandler(req, res) {
  try {
    const data = await getJoiningStatusHistory(req.params.offerId, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function verifyJoiningStatusHandler(req, res) {
  try {
    const joining_status = await verifyJoiningStatus(
      req.params.offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({ msg: "Joining verification updated", joining_status });
  } catch (error) {
    handleError(res, error);
  }
}

export async function reportStudentJoiningHandler(req, res) {
  try {
    const joining_status = await reportStudentJoining(
      req.params.offerId,
      req.body || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json({
      msg: "Joining report submitted for verification",
      joining_status,
    });
  } catch (error) {
    handleError(res, error);
  }
}

export async function listJoiningDashboardHandler(req, res) {
  try {
    const data = await listJoiningStatusesDashboard(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getStudentJoiningOverviewHandler(req, res) {
  try {
    const data = await getStudentJoiningOverview(buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function getOfferHistoryHandler(req, res) {
  try {
    const data = await getOfferHistory(
      req.params.offerId,
      req.query || {},
      buildActor(req),
    );
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}

export async function listInstituteOfferHistoryHandler(req, res) {
  try {
    const data = await listInstituteOfferHistory(req.query || {}, buildActor(req));
    res.status(StatusCodes.OK).json(data);
  } catch (error) {
    handleError(res, error);
  }
}
