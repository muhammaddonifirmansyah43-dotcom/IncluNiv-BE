import { matchMentor } from "../matcher/matcher.service.js";

export interface InitialMatchingAssignment {
  assignmentId: number;
  initialMatchingProcessId: string;
  studentId: number;
  classScheduleId: number;
  startAt: Date;
  endAt: Date;
  occurrenceDate: Date;
  location: string | null;
}

export interface InitialMatchingClaim {
  assignmentId: number;
  processId: string;
  claimToken: string;
  lockUntil: Date;
}

export type ClaimInitialMatchingResult =
  | {
      claimed: true;
      claim: InitialMatchingClaim;
      assignment: InitialMatchingAssignment;
    }
  | {
      claimed: false;
      reason: "NOT_FOUND" | "ALREADY_CLAIMED" | "NOT_DUE";
    };

export interface MentorCandidate {
  mentorId: number;
}

export interface InitialMatchingPersistence {
  getDueInitialMatchingAssignments(params?: {
    limit?: number;
    now?: Date;
  }): Promise<InitialMatchingAssignment[]>;

  claimInitialMatching(params: {
    processId: string;
    now?: Date;
  }): Promise<ClaimInitialMatchingResult>;

  getAvailableMentorCandidates(input: {
    assignmentId: number;
    startAt: Date;
    endAt: Date;
  }): Promise<MentorCandidate[]>;

  scheduleInitialMatchingRetry(params: {
    processId: string;
    claimToken: string;
    nextRetryAt: Date;
    reason: string;
  }): Promise<
    "SCHEDULED" | "CLAIM_LOST" | "ALREADY_FINALIZED"
  >;

  assignMentorToAssignment(params: {
    processId: string;
    claimToken: string;
    assignmentId: number;
    mentorId: number;
  }): Promise<
    | "ASSIGNED"
    | "ALREADY_ASSIGNED"
    | "MENTOR_NOT_AVAILABLE"
    | "CLAIM_LOST"
    | "NOT_FOUND"
  >;

  finalizeInitialMatchingWithoutMentor(params: {
    processId: string;
    claimToken: string;
    assignmentId: number;
    reason: "NO_MENTOR_AVAILABLE";
  }): Promise<
    "UNFULFILLED" | "ALREADY_FINALIZED" | "CLAIM_LOST"
  >;

  releaseInitialMatchingClaim(params: {
    processId: string;
    claimToken: string;
  }): Promise<
    "RELEASED" | "CLAIM_LOST" | "ALREADY_FINALIZED"
  >;
}

export interface InitialMatchingWorkerOptions {
  now?: Date;
  limit?: number;
  retryIntervalMs?: number;
  cutoffMinutes?: number;
}

export interface InitialMatchingWorkerResult {
  status: "COMPLETED";
  totalDue: number;
  claimed: number;
  assigned: number;
  alreadyAssigned: number;
  retryScheduled: number;
  unfulfilled: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export const DEFAULT_INITIAL_MATCHING_RETRY_INTERVAL_MS =
  30 * 60 * 1000;

export const DEFAULT_INITIAL_MATCHING_CUTOFF_MINUTES = 15;

const MINUTE_IN_MS = 60 * 1000;

/**
 * Menjalankan Initial Matching untuk seluruh proses
 * yang dikembalikan Persistence sebagai due.
 *
 * Worker hanya mengatur alur proses.
 * Seluruh query, transaksi, claim, dan perubahan database
 * ditangani oleh Persistence.
 */
export async function runInitialMatchingWorker(
  persistence: InitialMatchingPersistence,
  options: InitialMatchingWorkerOptions = {},
): Promise<InitialMatchingWorkerResult> {
  const now = options.now ?? new Date();

  const retryIntervalMs =
    options.retryIntervalMs ??
    DEFAULT_INITIAL_MATCHING_RETRY_INTERVAL_MS;

  const cutoffMinutes =
    options.cutoffMinutes ??
    DEFAULT_INITIAL_MATCHING_CUTOFF_MINUTES;

  if (Number.isNaN(now.getTime())) {
    throw new Error("Waktu pemrosesan tidak valid");
  }

  if (!Number.isFinite(retryIntervalMs) || retryIntervalMs <= 0) {
    throw new Error("Interval retry harus lebih besar dari nol");
  }

  if (!Number.isFinite(cutoffMinutes) || cutoffMinutes <= 0) {
    throw new Error("Cutoff harus lebih besar dari nol");
  }

  if (
    options.limit !== undefined &&
    (!Number.isInteger(options.limit) || options.limit <= 0)
  ) {
    throw new Error("Limit harus berupa bilangan bulat positif");
  }

  const dueAssignments =
    await persistence.getDueInitialMatchingAssignments({
      limit: options.limit,
      now,
    });

  let claimed = 0;
  let assigned = 0;
  let alreadyAssigned = 0;
  let retryScheduled = 0;
  let unfulfilled = 0;
  let skipped = 0;
  let failed = 0;

  const errors: string[] = [];

  for (const dueAssignment of dueAssignments) {
    let claim: InitialMatchingClaim | null = null;
    let ownershipResolved = false;

    try {
      const claimResult = await persistence.claimInitialMatching({
        processId: dueAssignment.initialMatchingProcessId,
        now,
      });

      if (!claimResult.claimed) {
        skipped++;
        continue;
      }

      claim = claimResult.claim;
      claimed++;

      const assignment = claimResult.assignment;

      if (
        Number.isNaN(assignment.startAt.getTime()) ||
        Number.isNaN(assignment.endAt.getTime()) ||
        assignment.endAt.getTime() <= assignment.startAt.getTime()
      ) {
        throw new Error("Rentang waktu Assignment tidak valid");
      }

      const cutoffAt =
        assignment.startAt.getTime() -
        cutoffMinutes * MINUTE_IN_MS;

      if (now.getTime() >= cutoffAt) {
        const outcome =
          await persistence.finalizeInitialMatchingWithoutMentor({
            processId: claim.processId,
            claimToken: claim.claimToken,
            assignmentId: assignment.assignmentId,
            reason: "NO_MENTOR_AVAILABLE",
          });

        ownershipResolved = true;

        if (outcome === "UNFULFILLED") {
          unfulfilled++;
        } else {
          skipped++;
        }

        continue;
      }

      const candidates =
        await persistence.getAvailableMentorCandidates({
          assignmentId: assignment.assignmentId,
          startAt: assignment.startAt,
          endAt: assignment.endAt,
        });

      const matchingResult = matchMentor(candidates);
      let retryReason = "NO_ELIGIBLE_MENTOR";

      if (matchingResult.status === "FOUND") {
        const outcome =
          await persistence.assignMentorToAssignment({
            processId: claim.processId,
            claimToken: claim.claimToken,
            assignmentId: assignment.assignmentId,
            mentorId: matchingResult.mentorId,
          });

        if (outcome === "ASSIGNED") {
          assigned++;
          ownershipResolved = true;
          continue;
        } else if (outcome === "ALREADY_ASSIGNED") {
          alreadyAssigned++;
          ownershipResolved = true;
          continue;
        } else if (outcome === "CLAIM_LOST") {
          skipped++;
          ownershipResolved = true;
          continue;
        } else if (outcome === "NOT_FOUND") {
          // NOT_FOUND: Persistence sudah menyelesaikan proses
          // dan membersihkan claim secara atomik.
          skipped++;
          ownershipResolved = true;
          continue;
        } else {
          // MENTOR_NOT_AVAILABLE: Kandidat tidak lagi valid saat
          // revalidasi dalam transaksi; jadwalkan retry sebelum cutoff.
          retryReason = "MENTOR_NOT_AVAILABLE";
        }
      }

      const nextRetryAt = new Date(
        Math.min(
          now.getTime() + retryIntervalMs,
          cutoffAt,
        ),
      );

      const retryOutcome =
        await persistence.scheduleInitialMatchingRetry({
          processId: claim.processId,
          claimToken: claim.claimToken,
          nextRetryAt,
          reason: retryReason,
        });

      ownershipResolved = true;

      if (retryOutcome === "SCHEDULED") {
        retryScheduled++;
      } else {
        skipped++;
      }
    } catch (error) {
      failed++;

      errors.push(
        `Initial Matching process ${dueAssignment.initialMatchingProcessId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );

      if (claim && !ownershipResolved) {
        try {
          await persistence.releaseInitialMatchingClaim({
            processId: claim.processId,
            claimToken: claim.claimToken,
          });
        } catch (releaseError) {
          errors.push(
            `Gagal melepaskan claim ${claim.processId}: ${
              releaseError instanceof Error
                ? releaseError.message
                : String(releaseError)
            }`,
          );
        }
      }
    }
  }

  return {
    status: "COMPLETED",
    totalDue: dueAssignments.length,
    claimed,
    assigned,
    alreadyAssigned,
    retryScheduled,
    unfulfilled,
    skipped,
    failed,
    errors,
  };
}
