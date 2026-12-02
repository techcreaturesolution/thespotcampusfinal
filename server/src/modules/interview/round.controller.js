import tbl_jobpost from "../job/job.model.js";
import tbl_application from "../application/application.model.js";
import tbl_candidate_round from "./round.model.js";
import tbl_interview from "./interview.model.js";
import { StatusCodes } from "http-status-codes";
import { NotFoundError } from "../../errors/customErrors.js";
import {
  addJobRound,
  archiveOrDeleteJobRound,
  authorizeJobRoundActor,
  configureJobRounds,
  getJobRoundsConfig,
  reorderJobRounds,
  updateJobRound,
} from "./round.service.js";

function buildRoundActor(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.collegeId || req.user?.college_id || null,
    companyId: req.user?.companyId || req.user?.company_id || null,
  };
}

function handleRoundError(res, error) {
  const status = error?.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  return res.status(status).json({ error: error?.message || "Round operation failed", msg: error?.message });
}

// Add / replace rounds configuration for a job
export const addRoundsToJob = async (req, res) => {
  try {
    const { id } = req.params;
    const { rounds, expected_version } = req.body || {};
    const result = await configureJobRounds(id, { rounds, expected_version }, buildRoundActor(req));
    res.status(StatusCodes.OK).json({
      msg: "Rounds configured",
      job: result.job,
      rounds: result.rounds,
      rounds_version: result.rounds_version,
      total_active_rounds: result.total_active_rounds,
    });
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Get rounds configuration for a job (or linked placement drive stages)
export const getJobRounds = async (req, res) => {
  try {
    const { id } = req.params;
    const includeArchived = req.query?.includeArchived === "true";
    const result = await getJobRoundsConfig(id, buildRoundActor(req), { includeArchived });
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Add a single round to a job
export const addJobRoundHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await addJobRound(id, req.body || {}, buildRoundActor(req));
    res.status(StatusCodes.CREATED).json({ msg: "Round added", ...result });
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Update a single round's metadata/configuration
export const updateJobRoundHandler = async (req, res) => {
  try {
    const { jobId, roundId } = req.params;
    const result = await updateJobRound(jobId, roundId, req.body || {}, buildRoundActor(req));
    res.status(StatusCodes.OK).json({ msg: "Round updated", ...result });
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Reorder non-archived rounds deterministically
export const reorderJobRoundsHandler = async (req, res) => {
  try {
    const { jobId } = req.params;
    const { ordered_round_ids, expected_version } = req.body || {};
    const result = await reorderJobRounds(jobId, ordered_round_ids, expected_version, buildRoundActor(req));
    res.status(StatusCodes.OK).json({ msg: "Rounds reordered", ...result });
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Soft-archive or safely delete a round
export const archiveOrDeleteJobRoundHandler = async (req, res) => {
  try {
    const { jobId, roundId } = req.params;
    const action = req.query?.action || req.body?.action || "archive";
    const expected_version = req.body?.expected_version;
    const result = await archiveOrDeleteJobRound(jobId, roundId, { action, expected_version }, buildRoundActor(req));
    res.status(StatusCodes.OK).json({
      msg: result.deleted ? "Round deleted" : "Round archived",
      ...result,
    });
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Update a specific round's status
export const updateRoundStatus = async (req, res) => {
  try {
    const { jobId, roundId } = req.params;
    const { status, active, expected_version } = req.body || {};
    const result = await updateJobRound(jobId, roundId, { status, active, expected_version }, buildRoundActor(req));
    res.status(StatusCodes.OK).json({ msg: "Round status updated", round: result.round, rounds_version: result.rounds_version });
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Get candidates for a specific round
export const getRoundCandidates = async (req, res) => {
  try {
    const { jobId, roundNumber } = req.params;

    const candidateRounds = await tbl_candidate_round
      .find({ job_id: jobId, round_number: parseInt(roundNumber) })
      .populate({
        path: "student_id",
        populate: [
          { path: "college_id", select: "college_name" },
          { path: "university_id", select: "university_name" },
        ]
      })
      .sort("-createdAt");

    res.status(StatusCodes.OK).json({ candidates: candidateRounds });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

// Advance candidates to next round (bulk)
export const advanceCandidates = async (req, res) => {
  try {
    const { jobId } = req.params;
    const { student_ids, current_round, action } = req.body;

    const job = await tbl_jobpost.findById(jobId);
    if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

    // If the job does not have multiple rounds configured
    if (!job.has_multiple_rounds || !job.rounds || job.rounds.length === 0) {
      for (const studentId of student_ids) {
        if (action === "pass") {
          await tbl_application.findOneAndUpdate(
            { job_id: jobId, student_id: studentId },
            { round_status: "all_cleared", final_result: "selected" }
          );
        } else {
          await tbl_application.findOneAndUpdate(
            { job_id: jobId, student_id: studentId },
            { round_status: "eliminated", final_result: "rejected" }
          );
        }
      }
      return res.status(StatusCodes.OK).json({ msg: `Candidates ${action === "pass" ? "selected" : "rejected"}` });
    }

    const nextRound = current_round + 1;
    const totalRounds = job.rounds.length;

    for (const studentId of student_ids) {
      const app = await tbl_application.findOne({ job_id: jobId, student_id: studentId });
      if (!app) continue;

      const currentRoundData = job.rounds.find((r) => r.round_number === current_round) || job.rounds[0];

      // Update current round status (upsert in case round wasn't initialized)
      await tbl_candidate_round.findOneAndUpdate(
        { job_id: jobId, student_id: studentId, round_number: current_round },
        {
          job_id: jobId,
          student_id: studentId,
          application_id: app._id,
          round_id: currentRoundData._id,
          round_number: current_round,
          round_type: currentRoundData.round_type,
          status: action === "pass" ? "passed" : "failed",
          completed_at: new Date(),
        },
        { upsert: true, new: true }
      );

      if (action === "pass" && nextRound <= totalRounds) {
        const nextRoundData = job.rounds.find((r) => r.round_number === nextRound);
        // Create next round entry
        await tbl_candidate_round.findOneAndUpdate(
          { job_id: jobId, student_id: studentId, round_number: nextRound },
          {
            job_id: jobId,
            student_id: studentId,
            application_id: app._id,
            round_id: nextRoundData._id,
            round_number: nextRound,
            round_type: nextRoundData.round_type,
            status: "pending",
          },
          { upsert: true, new: true }
        );

        // Update application
        await tbl_application.findOneAndUpdate(
          { job_id: jobId, student_id: studentId },
          { current_round: nextRound, round_status: "in_progress" }
        );
      } else if (action === "pass" && nextRound > totalRounds) {
        // All rounds cleared
        await tbl_application.findOneAndUpdate(
          { job_id: jobId, student_id: studentId },
          { round_status: "all_cleared", final_result: "selected" }
        );
      } else {
        // Failed
        await tbl_application.findOneAndUpdate(
          { job_id: jobId, student_id: studentId },
          { round_status: "eliminated", final_result: "rejected" }
        );
      }
    }

    // Auto-update round configuration statuses on candidate advancement
    const currentRoundConfig = job.rounds.find((r) => r.round_number === current_round);
    if (currentRoundConfig) {
      currentRoundConfig.status = "completed";
    }

    if (action === "pass" && nextRound <= totalRounds) {
      const nextRoundConfig = job.rounds.find((r) => r.round_number === nextRound);
      if (nextRoundConfig) {
        nextRoundConfig.status = "active";
      }
    }

    await job.save();

    res.status(StatusCodes.OK).json({ msg: `Candidates ${action === "pass" ? "advanced" : "eliminated"}` });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

// Update individual candidate round result
export const updateCandidateRound = async (req, res) => {
  try {
    const { id } = req.params;
    const updated = await tbl_candidate_round.findByIdAndUpdate(id, req.body, { new: true });
    if (!updated) throw new NotFoundError(`No candidate round with id: ${id}`);

    // Sync score and remarks to any associated interview
    if (req.body.score !== undefined || req.body.remarks !== undefined) {
      await tbl_interview.findOneAndUpdate(
        { candidate_round_id: id },
        {
          status: "completed",
          ended_at: new Date(),
          rating: req.body.score,
          interviewer_notes: req.body.remarks,
        }
      );
    }

    res.status(StatusCodes.OK).json({ msg: "Updated", candidateRound: updated });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

// Initialize first round for all approved applications
export const initializeFirstRound = async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await tbl_jobpost.findById(jobId);
    if (!job) throw new NotFoundError(`No job with id: ${jobId}`);
    authorizeJobRoundActor(job, buildRoundActor(req), { write: false });
    if (!job.rounds || job.rounds.length === 0) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "No rounds configured for this job" });
    }

    const firstRound = job.rounds[0];
    const applications = await tbl_application.find({
      job_id: jobId,
    });

    const created = [];
    for (const app of applications) {
      const existing = await tbl_candidate_round.findOne({
        job_id: jobId,
        student_id: app.student_id,
        round_number: 1,
      });

      if (!existing) {
        const cr = await tbl_candidate_round.create({
          job_id: jobId,
          student_id: app.student_id,
          application_id: app._id,
          round_id: firstRound._id,
          round_number: 1,
          round_type: firstRound.round_type,
        });
        created.push(cr);

        await tbl_application.findByIdAndUpdate(app._id, {
          current_round: 1,
          total_rounds: job.rounds.length,
          round_status: "in_progress",
          application_status: "1",
        });
      }
    }

    // Activate first round
    firstRound.status = "active";
    await job.save();

    res.status(StatusCodes.OK).json({
      msg: `${created.length} candidates initialized for Round 1`,
      count: created.length,
    });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

// Get round progress summary for a job
export const getRoundProgress = async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await tbl_jobpost.findById(jobId);
    if (!job) throw new NotFoundError(`No job with id: ${jobId}`);
    authorizeJobRoundActor(job, buildRoundActor(req), { write: false });

    let updatedRounds = false;

    // Self-healing: Advancing passed candidates who are missing their next round entries
    for (let roundNumber = 1; roundNumber < job.rounds.length; roundNumber++) {
      const passedCandidates = await tbl_candidate_round.find({
        job_id: job._id,
        round_number: roundNumber,
        status: "passed",
      });

      const nextRoundNumber = roundNumber + 1;
      const nextRoundData = job.rounds.find((r) => r.round_number === nextRoundNumber);

      if (nextRoundData) {
        for (const candidate of passedCandidates) {
          const existingNext = await tbl_candidate_round.findOne({
            job_id: job._id,
            student_id: candidate.student_id,
            round_number: nextRoundNumber,
          });

          if (!existingNext) {
            await tbl_candidate_round.create({
              job_id: job._id,
              student_id: candidate.student_id,
              application_id: candidate.application_id,
              round_id: nextRoundData._id,
              round_number: nextRoundNumber,
              round_type: nextRoundData.round_type,
              status: "pending",
            });

            await tbl_application.findOneAndUpdate(
              { job_id: job._id, student_id: candidate.student_id },
              { current_round: nextRoundNumber, round_status: "in_progress" }
            );

            updatedRounds = true;
          }
        }
      }
    }

    const progress = [];

    for (const round of job.rounds) {
      if (round.is_archived) continue;
      const stats = await tbl_candidate_round.aggregate([
        { $match: { job_id: job._id, round_number: round.round_number } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]);

      const statusMap = {};
      stats.forEach((s) => {
        statusMap[s._id] = s.count;
      });

      const total = Object.values(statusMap).reduce((a, b) => a + b, 0);
      const pending = statusMap.pending || 0;
      const in_progress = statusMap.in_progress || 0;
      const passed = statusMap.passed || 0;
      const failed = statusMap.failed || 0;
      const absent = statusMap.absent || 0;

      // Dynamically calculate round configuration status based on candidate progress
      let dynamicStatus = round.status;
      if (total > 0) {
        if (pending === 0 && in_progress === 0) {
          dynamicStatus = "completed";
        } else {
          dynamicStatus = "active";
        }
      } else {
        if (round.round_number > 1) {
          dynamicStatus = "pending";
        }
      }

      // Check if we need to dynamically transition round configuration status
      if (round.status !== dynamicStatus) {
        round.status = dynamicStatus;
        updatedRounds = true;
      }

      progress.push({
        _id: round._id,
        round_number: round.round_number,
        round_key: round.round_key,
        round_name: round.round_name,
        round_type: round.round_type,
        round_description: round.round_description || "",
        pass_criteria: round.pass_criteria || "",
        is_eliminatory: round.is_eliminatory !== false,
        active: round.active !== false,
        requires_attendance: Boolean(round.requires_attendance),
        interview_mode: round.interview_mode || "none",
        duration_minutes: round.duration_minutes,
        status: dynamicStatus,
        candidates: {
          total,
          pending,
          in_progress,
          passed,
          failed,
          absent,
        },
      });
    }

    // Save changes to database if any round status was auto-corrected
    if (updatedRounds) {
      await job.save();
    }

    const totalApplications = await tbl_application.countDocuments({ job_id: jobId });
    const initializedCount = await tbl_candidate_round.countDocuments({ job_id: jobId, round_number: 1 });
    const uninitializedCount = Math.max(0, totalApplications - initializedCount);

    res.status(StatusCodes.OK).json({
      progress,
      job_title: job.job_title,
      rounds_version: job.rounds_version || 1,
      uninitialized_count: uninitializedCount
    });
  } catch (error) {
    handleRoundError(res, error);
  }
};

// Get student's round status for a job (student-safe filtered view)
export const getStudentRoundStatus = async (req, res) => {
  try {
    const { jobId } = req.params;
    const studentId = req.user.userId;
    const config = await getJobRoundsConfig(jobId, buildRoundActor(req));
    const rounds = await tbl_candidate_round
      .find({ job_id: jobId, student_id: studentId })
      .sort("round_number");
    const application = await tbl_application.findOne({ job_id: jobId, student_id: studentId });

    res.status(StatusCodes.OK).json({
      job_title: config.job_title,
      total_rounds: config.total_active_rounds,
      rounds_config: config.rounds,
      source: config.source,
      my_rounds: rounds,
      application,
    });
  } catch (error) {
    handleRoundError(res, error);
  }
};
