import {
  canAttemptAnotherCandidate,
  decideCandidateFailure,
  getReplacementAction,
  MAX_REPLACEMENT_TECHNICAL_ATTEMPTS,
} from "./replacement-policy.service";

import {
  hasReplacementSearchDeadlinePassed,
} from "./replacement-deadline.service";

import type {
  HandleReplacementCutoffInput,
  HandleReplacementRetryInput,
  MatcherResult,
  RevalidatedReplacementContext,
  ReplacementErrorCode,
  ReplacementOutcome,
} from "./replacement.types";

import type {
  ReplacementOrchestratorDependencies,
} from "./replacement.ports";

export interface ReplacementOrchestratorOptions {
  now?: () => Date;
}

type PersistenceErrorCode = ReplacementErrorCode;

const REPLACEMENT_ERROR_CODES = new Set<string>([
  "PROCESS_NOT_FOUND",
  "ASSIGNMENT_NOT_FOUND",
  "PROCESS_LOCK_INVALID",
  "INVALID_REPLACEMENT_PROCESS_LOCK_INPUT",
  "ASSIGNMENT_LOCK_INVALID",
  "ASSIGNMENT_OWNED_BY_OTHER_PROCESS",
  "PROCESS_ALREADY_COMPLETED",
  "CUTOFF_REACHED",
  "CUTOFF_NOT_REACHED",
  "TRIGGER_MISMATCH",
  "INVALID_FINALIZATION_REASON",
  "INVALID_UNFULFILLED_REASON_FOR_TRIGGER",
  "CANDIDATE_INVALID",
  "SERIALIZATION_CONFLICT",
  "ATTEMPT_ALREADY_EXISTS",
  "REPLACEMENT_CANDIDATE_SNAPSHOT_NOT_FOUND",
  "INVALID_REPLACEMENT_CANDIDATE_INPUT",
  "INVALID_REPLACEMENT_ATTEMPT_INPUT",
  "INVALID_TECHNICAL_RETRY_INPUT",
  "TECHNICAL_RETRY_STATE_INVALID",
  "INVALID_ACTIVITY_CONFLICT_INPUT",
]);

function getPersistenceErrorCode(
  error: unknown
): PersistenceErrorCode | undefined {
  if (
    typeof error !== "object" ||
    error === null ||
    !("code" in error)
  ) {
    return undefined;
  }

  const code = (error as { code?: unknown }).code;

  if (typeof code !== "string" || !REPLACEMENT_ERROR_CODES.has(code)) {
    return undefined;
  }

  return code as PersistenceErrorCode;
}
function isLockLost(error: unknown): boolean {
  const code = getPersistenceErrorCode(error);

  return (
    code === "PROCESS_LOCK_INVALID" ||
    code === "ASSIGNMENT_LOCK_INVALID" ||
    code === "ASSIGNMENT_OWNED_BY_OTHER_PROCESS"
  );
}

function getFinalizationReason(
  context: RevalidatedReplacementContext
) {
  return context.triggerType === "PERMISSION"
    ? "NO_REPLACEMENT_FOUND"
    : "MENTOR_SCHEDULE_CONFLICT_NO_REPLACEMENT";
}

function isCutoffReached(
  context: RevalidatedReplacementContext,
  now: () => Date
): boolean {
  return (
    getReplacementAction({
      startAt: context.startAt,
      now: now(),
    }) === "FINALIZE_WITHOUT_REPLACEMENT"
  );
}

async function finalizeWithoutReplacement(
  replacementProcessId: string,
  processLockToken: string,
  context: RevalidatedReplacementContext,
  dependencies: ReplacementOrchestratorDependencies
): Promise<ReplacementOutcome> {
  await dependencies.persistence.releaseAssignmentMentorWithoutReplacement({
    replacementProcessId,
    processLockToken,
    replacementLockToken: context.replacementLockToken,
    assignmentId: context.assignmentId,
    currentMentorId: context.currentMentor.mentorId,
    triggerType: context.triggerType,
    permissionId: context.permissionId,
    reason: getFinalizationReason(context),
  });

  return {
    status: "RELEASED_WITHOUT_REPLACEMENT",
    replacementProcessId,
    assignmentId: context.assignmentId,
    triggerType: context.triggerType,
  };
}

async function scheduleWaitingForRetry(
  replacementProcessId: string,
  processLockToken: string,
  assignmentId: number,
  reason:
    | "NO_ELIGIBLE_MENTOR"
    | "CANDIDATES_EXHAUSTED"
    | "SERIALIZATION_RETRY"
    | "SERIALIZATION_RETRY_EXHAUSTED",
  dependencies: ReplacementOrchestratorDependencies
): Promise<ReplacementOutcome> {
  const result =
    await dependencies.persistence.scheduleReplacementRetry({
      replacementProcessId,
      processLockToken,
      reason,
    });

  return {
    status: "WAITING_FOR_RETRY",
    replacementProcessId,
    assignmentId,
    nextRetryAt: result.nextRetryAt,
    reason,
  };
}

async function scheduleTechnicalRetry(
  replacementProcessId: string,
  processLockToken: string,
  assignmentId: number,
  mentorId: number,
  dependencies: ReplacementOrchestratorDependencies
): Promise<ReplacementOutcome> {
  const state = await dependencies.persistence.recordTechnicalRetry({
    replacementProcessId,
    processLockToken,
    mentorId,
  });

  const technicalAttemptsUsed =
    state.technicalRecoveryPending
      ? MAX_REPLACEMENT_TECHNICAL_ATTEMPTS
      : state.technicalRetryCount;

  const decision = decideCandidateFailure({
    errorCode: "SERIALIZATION_CONFLICT",
    technicalAttemptsUsed,
  });

  const reason =
    decision === "SCHEDULE_TECHNICAL_RECOVERY"
      ? "SERIALIZATION_RETRY_EXHAUSTED"
      : "SERIALIZATION_RETRY";

  return await scheduleWaitingForRetry(
    replacementProcessId,
    processLockToken,
    assignmentId,
    reason,
    dependencies
  );
}

function validateMatcherResult(
  result: MatcherResult,
  eligibleMentorIds: number[]
): number | null {
  if (result.status === "NO_ELIGIBLE_MENTOR") {
    if (result.mentorId !== null) {
      throw new Error(
        "Matcher mengembalikan hasil NO_ELIGIBLE_MENTOR yang tidak valid"
      );
    }

    return null;
  }

  if (result.status !== "FOUND") {
    throw new Error("Status hasil Matcher tidak dikenal");
  }

  if (
    !Number.isSafeInteger(result.mentorId) ||
    result.mentorId <= 0 ||
    !eligibleMentorIds.includes(result.mentorId)
  ) {
    throw new Error(
      "Matcher memilih mentor yang tidak terdapat dalam kandidat eligible"
    );
  }

  return result.mentorId;
}

export async function handleReplacementRetry(
  input: HandleReplacementRetryInput,
  dependencies: ReplacementOrchestratorDependencies,
  options: ReplacementOrchestratorOptions = {}
): Promise<ReplacementOutcome> {
  const now = options.now ?? (() => new Date());

  let context: RevalidatedReplacementContext | undefined;

  try {
    const revalidation =
      await dependencies.persistence.revalidateReplacementContext({
        replacementProcessId: input.replacementProcessId,
        processLockToken: input.processLockToken,
      });

    if (revalidation.status === "LOCK_LOST") {
      return { status: "LOCK_LOST" };
    }

    if (revalidation.status === "SUPERSEDED") {
      return {
        status: "SUPERSEDED",
        replacementProcessId: input.replacementProcessId,
        assignmentId: revalidation.assignmentId,
      };
    }

    context = revalidation.context;

    if (isCutoffReached(context, now)) {
      return await finalizeWithoutReplacement(
        input.replacementProcessId,
        input.processLockToken,
        context,
        dependencies
      );
    }

    const transferCandidate = async (
      mentorId: number,
      isTechnicalRecovery = false
    ): Promise<ReplacementOutcome | null> => {
      if (isCutoffReached(context!, now)) {
        return await finalizeWithoutReplacement(
          input.replacementProcessId,
          input.processLockToken,
          context!,
          dependencies
        );
      }

      try {
        const transfer =
          await dependencies.persistence.transferAssignmentMentor({
            replacementProcessId: input.replacementProcessId,
            processLockToken: input.processLockToken,
            replacementLockToken: context!.replacementLockToken,
            assignmentId: context!.assignmentId,
            currentMentorId: context!.currentMentor.mentorId,
            replacementMentorId: mentorId,
            triggerType: context!.triggerType,
            permissionId: context!.permissionId,
          });

        if (
          transfer.assignmentId !== context!.assignmentId ||
          transfer.previousMentorId !== context!.currentMentor.mentorId ||
          transfer.replacementMentorId !== mentorId
        ) {
          throw new Error(
            "Hasil transfer tidak sesuai dengan konteks replacement"
          );
        }

        return {
          status: "REPLACED",
          replacementProcessId: input.replacementProcessId,
          assignmentId: context!.assignmentId,
          replacementMentorId: mentorId,
        };
      } catch (error) {
        const code = getPersistenceErrorCode(error);

        if (code === "CANDIDATE_INVALID") {
          const decision = decideCandidateFailure({
            errorCode: code,
            technicalAttemptsUsed: 0,
          });

          if (decision === "EXCLUDE_AND_CONTINUE") {
            if (!isTechnicalRecovery) {
              await dependencies.persistence.recordReplacementAttempt({
                replacementProcessId: input.replacementProcessId,
                processLockToken: input.processLockToken,
                mentorId,
                status: "REJECTED",
                failureReason: "CANDIDATE_INVALID",
              });
            }

            return null;
          }
        }

        if (code === "SERIALIZATION_CONFLICT") {
          return await scheduleTechnicalRetry(
            input.replacementProcessId,
            input.processLockToken,
            context!.assignmentId,
            mentorId,
            dependencies
          );
        }

        throw error;
      }
    };

    // Technical recovery: coba mentor yang sebelumnya gagal
    // karena konflik transaksi sebelum meminta kandidat baru.
    if (context.technicalRetryMentorId !== null) {
      const recovery =
        await dependencies.persistence.revalidateTechnicalRecoveryCandidate({
          replacementProcessId: input.replacementProcessId,
          processLockToken: input.processLockToken,
          replacementLockToken: context.replacementLockToken,
          assignmentId: context.assignmentId,
          mentorId: context.technicalRetryMentorId,
        });

      if (recovery.status === "ELIGIBLE") {
        const outcome = await transferCandidate(recovery.mentorId, true);

        if (outcome !== null) {
          return outcome;
        }
      }
    }

    // Snapshot dibuat sekali dan dipertahankan selama proses replacement.
    const candidateSnapshot =
      await dependencies.persistence.saveInitialCandidateSnapshot({
        replacementProcessId: input.replacementProcessId,
        processLockToken: input.processLockToken,
      });

    while (!isCutoffReached(context, now)) {
      const attemptedMentorIds =
        await dependencies.persistence.getAttemptedMentorIds({
          replacementProcessId: input.replacementProcessId,
          processLockToken: input.processLockToken,
        });

      if (
        !canAttemptAnotherCandidate({
          initialCandidateCount: candidateSnapshot.length,
          attemptedDistinctCandidateCount: attemptedMentorIds.length,
        })
      ) {
        return await scheduleWaitingForRetry(
          input.replacementProcessId,
          input.processLockToken,
          context.assignmentId,
          candidateSnapshot.length === 0
            ? "NO_ELIGIBLE_MENTOR"
            : "CANDIDATES_EXHAUSTED",
          dependencies
        );
      }

      const eligibleCandidates =
        await dependencies.persistence.getEligibleMentorCandidates({
          replacementProcessId: input.replacementProcessId,
          processLockToken: input.processLockToken,
          replacementLockToken: context.replacementLockToken,
          assignmentId: context.assignmentId,
          candidateMentorIds: candidateSnapshot,
          excludedMentorIds: [
            ...new Set([
              context.currentMentor.mentorId,
              ...attemptedMentorIds,
            ]),
          ],
        });

      if (eligibleCandidates.length === 0) {
        return await scheduleWaitingForRetry(
          input.replacementProcessId,
          input.processLockToken,
          context.assignmentId,
          "NO_ELIGIBLE_MENTOR",
          dependencies
        );
      }

      const matcherResult = dependencies.matcher.matchMentor(
        eligibleCandidates.map((candidate) => ({
          mentorId: candidate.mentorId,
        }))
      );

      const selectedMentorId = validateMatcherResult(
        matcherResult,
        eligibleCandidates.map((candidate) => candidate.mentorId)
      );

      if (selectedMentorId === null) {
        return await scheduleWaitingForRetry(
          input.replacementProcessId,
          input.processLockToken,
          context.assignmentId,
          "NO_ELIGIBLE_MENTOR",
          dependencies
        );
      }

      const outcome = await transferCandidate(selectedMentorId);

      if (outcome !== null) {
        return outcome;
      }

      // Kandidat invalid sudah dicatat REJECTED.
      // Loop berikutnya meminta daftar eligible terbaru.
    }

    return await finalizeWithoutReplacement(
      input.replacementProcessId,
      input.processLockToken,
      context,
      dependencies
    );
  } catch (error) {
    if (isLockLost(error)) {
      return { status: "LOCK_LOST" };
    }

    const code = getPersistenceErrorCode(error);

    if (code === "CUTOFF_NOT_REACHED") {
      return { status: "WAITING_FOR_CUTOFF" };
    }

    if (code === "CUTOFF_REACHED" && context) {
      return await finalizeWithoutReplacement(
        input.replacementProcessId,
        input.processLockToken,
        context,
        dependencies
      );
    }

    throw error;
  }
}

export async function handleReplacementCutoff(
  input: HandleReplacementCutoffInput,
  dependencies: ReplacementOrchestratorDependencies,
  options: ReplacementOrchestratorOptions = {}
): Promise<ReplacementOutcome> {
  const now = options.now ?? (() => new Date());

  try {
    const revalidation =
      await dependencies.persistence.revalidateReplacementContext({
        replacementProcessId: input.replacementProcessId,
        processLockToken: input.processLockToken,
      });

    if (revalidation.status === "LOCK_LOST") {
      return { status: "LOCK_LOST" };
    }

    if (revalidation.status === "SUPERSEDED") {
      return {
        status: "SUPERSEDED",
        replacementProcessId: input.replacementProcessId,
        assignmentId: revalidation.assignmentId,
      };
    }

    const context = revalidation.context;

    if (
      !hasReplacementSearchDeadlinePassed(
        context.startAt,
        now()
      )
    ) {
      return { status: "WAITING_FOR_CUTOFF" };
    }

    return await finalizeWithoutReplacement(
      input.replacementProcessId,
      input.processLockToken,
      context,
      dependencies
    );
  } catch (error) {
    if (isLockLost(error)) {
      return { status: "LOCK_LOST" };
    }

    if (getPersistenceErrorCode(error) === "CUTOFF_NOT_REACHED") {
      return { status: "WAITING_FOR_CUTOFF" };
    }

    throw error;
  }
}



