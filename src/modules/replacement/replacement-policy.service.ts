import {
  hasReplacementSearchDeadlinePassed,
} from "./replacement-deadline.service";

/**
 * Replacement Policy Service
 * Owner: Doni
 *
 * Pure business rules for Replacement Orchestrator.
 * Tidak melakukan query database atau mutasi Persistence.
 */

export const MAX_REPLACEMENT_TECHNICAL_ATTEMPTS = 3;

// ======================================================
// 1. REPLACEMENT ACTION
// ======================================================

export type ReplacementAction =
  | "RUN_MATCHER"
  | "FINALIZE_WITHOUT_REPLACEMENT";

export interface GetReplacementActionInput {
  startAt: Date;
  now: Date;
}

export function getReplacementAction(
  input: GetReplacementActionInput
): ReplacementAction {
  if (
    Number.isNaN(input.startAt.getTime()) ||
    Number.isNaN(input.now.getTime())
  ) {
    throw new Error("Waktu Replacement tidak valid");
  }

  return hasReplacementSearchDeadlinePassed(
    input.startAt,
    input.now
  )
    ? "FINALIZE_WITHOUT_REPLACEMENT"
    : "RUN_MATCHER";
}

// ======================================================
// 2. CANDIDATE ATTEMPT LIMIT
// ======================================================

export interface CandidateAttemptLimitInput {
  initialCandidateCount: number;
  attemptedDistinctCandidateCount: number;
}

export function canAttemptAnotherCandidate(
  input: CandidateAttemptLimitInput
): boolean {
  const {
    initialCandidateCount,
    attemptedDistinctCandidateCount,
  } = input;

  if (
    !Number.isSafeInteger(initialCandidateCount) ||
    initialCandidateCount < 0
  ) {
    throw new Error("Jumlah kandidat awal tidak valid");
  }

  if (
    !Number.isSafeInteger(attemptedDistinctCandidateCount) ||
    attemptedDistinctCandidateCount < 0
  ) {
    throw new Error("Jumlah kandidat yang dicoba tidak valid");
  }

  return attemptedDistinctCandidateCount < initialCandidateCount;
}

// ======================================================
// 3. CANDIDATE FAILURE DECISION
// ======================================================

export type CandidateFailureDecision =
  | "EXCLUDE_AND_CONTINUE"
  | "RETRY_SAME_CANDIDATE"
  | "SCHEDULE_TECHNICAL_RECOVERY"
  | "PROPAGATE_ERROR";

export interface DecideCandidateFailureInput {
  errorCode: string;
  technicalAttemptsUsed: number;
}

export function decideCandidateFailure(
  input: DecideCandidateFailureInput
): CandidateFailureDecision {
  const {
    errorCode,
    technicalAttemptsUsed,
  } = input;

  if (
    !Number.isSafeInteger(technicalAttemptsUsed) ||
    technicalAttemptsUsed < 0 ||
    technicalAttemptsUsed > MAX_REPLACEMENT_TECHNICAL_ATTEMPTS
  ) {
    throw new Error("Jumlah percobaan teknis tidak valid");
  }

  if (errorCode === "CANDIDATE_INVALID") {
    return "EXCLUDE_AND_CONTINUE";
  }

  if (errorCode === "SERIALIZATION_CONFLICT") {
    return technicalAttemptsUsed < MAX_REPLACEMENT_TECHNICAL_ATTEMPTS
      ? "RETRY_SAME_CANDIDATE"
      : "SCHEDULE_TECHNICAL_RECOVERY";
  }

  return "PROPAGATE_ERROR";
}
