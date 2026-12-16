import { prisma } from "../../../config/prisma.js";
import {
  assignMentorToAssignment,
  claimInitialMatching,
  finalizeInitialMatchingWithoutMentor,
  getAvailableMentorCandidates,
  getDueInitialMatchingAssignments,
  InitialMatchingPersistenceError,
  releaseInitialMatchingClaim,
  scheduleInitialMatchingRetry,
  type DueInitialMatchingAssignment,
} from "../../assignments/initial-matching.persistence.js";
import type {
  ClaimInitialMatchingResult,
  InitialMatchingAssignment,
  InitialMatchingPersistence,
} from "./initial-matching.worker.js";

export const DEFAULT_INITIAL_MATCHING_LOCK_DURATION_MS = 60_000;

export interface InitialMatchingProcessLookupRecord {
  id: string;
  assignmentId: number;
  assignment: {
    id: number;
    studentId: number;
    classScheduleId: number | null;
    occurrenceDate: Date | null;
    startAt: Date;
    endAt: Date;
    location: string | null;
  };
}

export interface InitialMatchingPersistenceFunctions {
  getDueInitialMatchingAssignments: typeof getDueInitialMatchingAssignments;
  claimInitialMatching: typeof claimInitialMatching;
  getAvailableMentorCandidates: typeof getAvailableMentorCandidates;
  scheduleInitialMatchingRetry: typeof scheduleInitialMatchingRetry;
  assignMentorToAssignment: typeof assignMentorToAssignment;
  finalizeInitialMatchingWithoutMentor: typeof finalizeInitialMatchingWithoutMentor;
  releaseInitialMatchingClaim: typeof releaseInitialMatchingClaim;
  findProcessById?: (
    processId: string,
  ) => Promise<InitialMatchingProcessLookupRecord | null>;
}

export interface InitialMatchingPersistenceAdapterOptions {
  lockDurationMs?: number;
  now?: () => Date;
}

function isPersistenceErrorWithCodes(
  error: unknown,
  codes: readonly string[],
): error is InitialMatchingPersistenceError {
  return (
    error instanceof InitialMatchingPersistenceError &&
    codes.includes(error.code)
  );
}

function mapDueAssignment(
  row: DueInitialMatchingAssignment,
): InitialMatchingAssignment {
  const startAt = new Date(row.startAt);
  const endAt = new Date(row.endAt);
  const occurrenceDate = row.occurrenceDate
    ? new Date(row.occurrenceDate)
    : startAt;

  return {
    assignmentId: row.assignmentId,
    initialMatchingProcessId: row.processId,
    studentId: row.studentId,
    classScheduleId: row.classScheduleId ?? 0,
    startAt,
    endAt,
    occurrenceDate,
    location: row.location,
  };
}

async function defaultFindProcessById(
  processId: string,
): Promise<InitialMatchingProcessLookupRecord | null> {
  return prisma.initialMatchingProcess.findUnique({
    where: {
      id: processId,
    },
    select: {
      id: true,
      assignmentId: true,
      assignment: {
        select: {
          id: true,
          studentId: true,
          classScheduleId: true,
          occurrenceDate: true,
          startAt: true,
          endAt: true,
          location: true,
        },
      },
    },
  });
}

/**
 * Adapter yang menerjemahkan kontrak InitialMatchingPersistence (Worker)
 * ke fungsi-fungsi pada modul Persistence Initial Matching.
 */
export function createInitialMatchingPersistenceAdapter(
  persistence: InitialMatchingPersistenceFunctions = {
    getDueInitialMatchingAssignments,
    claimInitialMatching,
    getAvailableMentorCandidates,
    scheduleInitialMatchingRetry,
    assignMentorToAssignment,
    finalizeInitialMatchingWithoutMentor,
    releaseInitialMatchingClaim,
  },
  options: InitialMatchingPersistenceAdapterOptions = {},
): InitialMatchingPersistence {
  const lockDurationMs =
    options.lockDurationMs ?? DEFAULT_INITIAL_MATCHING_LOCK_DURATION_MS;
  const getNow = options.now ?? (() => new Date());
  const findProcessById =
    persistence.findProcessById ?? defaultFindProcessById;

  if (!Number.isInteger(lockDurationMs) || lockDurationMs <= 0) {
    throw new RangeError(
      "lockDurationMs harus berupa bilangan bulat positif.",
    );
  }

  const processContextMap = new Map<
    string,
    { assignmentId: number; now?: Date }
  >();

  async function resolveAssignmentId(processId: string): Promise<number | null> {
    const cached = processContextMap.get(processId);
    if (cached !== undefined) {
      return cached.assignmentId;
    }

    const process = await findProcessById(processId);
    if (!process) {
      return null;
    }

    processContextMap.set(processId, { assignmentId: process.assignmentId });
    return process.assignmentId;
  }

  function resolveEffectiveNow(processId: string): Date {
    return processContextMap.get(processId)?.now ?? getNow();
  }

  return {
    async getDueInitialMatchingAssignments(params) {
      const dueRows = await persistence.getDueInitialMatchingAssignments(params);
      const mapped = dueRows.map(mapDueAssignment);

      for (const item of mapped) {
        processContextMap.set(item.initialMatchingProcessId, {
          assignmentId: item.assignmentId,
          now: params?.now,
        });
      }

      return mapped;
    },

    async claimInitialMatching(params): Promise<ClaimInitialMatchingResult> {
      const process = await findProcessById(params.processId);

      if (!process) {
        processContextMap.delete(params.processId);
        return {
          claimed: false,
          reason: "NOT_FOUND",
        };
      }

      const effectiveNow = params.now ?? getNow();
      processContextMap.set(process.id, {
        assignmentId: process.assignmentId,
        now: params.now,
      });

      try {
        const claimed = await persistence.claimInitialMatching({
          assignmentId: process.assignmentId,
          lockDurationMs,
          now: effectiveNow,
        });

        const startAt = new Date(process.assignment.startAt);
        const endAt = new Date(process.assignment.endAt);
        const occurrenceDate = process.assignment.occurrenceDate
          ? new Date(process.assignment.occurrenceDate)
          : startAt;

        return {
          claimed: true,
          claim: {
            assignmentId: claimed.assignmentId,
            processId: claimed.processId,
            claimToken: claimed.processLockToken,
            lockUntil: claimed.processLockUntil,
          },
          assignment: {
            assignmentId: process.assignment.id,
            initialMatchingProcessId: claimed.processId,
            studentId: process.assignment.studentId,
            classScheduleId: process.assignment.classScheduleId ?? 0,
            startAt,
            endAt,
            occurrenceDate,
            location: process.assignment.location,
          },
        };
      } catch (error) {
        processContextMap.delete(params.processId);

        if (
          isPersistenceErrorWithCodes(error, [
            "INITIAL_MATCHING_PROCESS_NOT_FOUND",
            "ASSIGNMENT_NOT_FOUND",
          ])
        ) {
          return {
            claimed: false,
            reason: "NOT_FOUND",
          };
        }

        if (isPersistenceErrorWithCodes(error, ["PROCESS_NOT_DUE"])) {
          return {
            claimed: false,
            reason: "NOT_DUE",
          };
        }

        throw error;
      }
    },

    async getAvailableMentorCandidates(input) {
      return persistence.getAvailableMentorCandidates(input);
    },

    async scheduleInitialMatchingRetry(params) {
      const assignmentId = await resolveAssignmentId(params.processId);
      const effectiveNow = resolveEffectiveNow(params.processId);

      if (assignmentId === null) {
        processContextMap.delete(params.processId);
        return "ALREADY_FINALIZED";
      }

      try {
        await persistence.scheduleInitialMatchingRetry({
          assignmentId,
          processLockToken: params.claimToken,
          nextRetryAt: params.nextRetryAt,
          now: effectiveNow,
        });

        return "SCHEDULED";
      } catch (error) {
        if (isPersistenceErrorWithCodes(error, ["PROCESS_LOCK_INVALID"])) {
          return "CLAIM_LOST";
        }

        if (
          isPersistenceErrorWithCodes(error, [
            "PROCESS_NOT_DUE",
            "INITIAL_MATCHING_PROCESS_NOT_FOUND",
            "ASSIGNMENT_NOT_FOUND",
          ])
        ) {
          return "ALREADY_FINALIZED";
        }

        throw error;
      } finally {
        processContextMap.delete(params.processId);
      }
    },

    async assignMentorToAssignment(params) {
      const effectiveNow = resolveEffectiveNow(params.processId);
      let keepContextForRetry = false;

      try {
        await persistence.assignMentorToAssignment({
          assignmentId: params.assignmentId,
          mentorId: params.mentorId,
          processLockToken: params.claimToken,
          now: effectiveNow,
        });

        return "ASSIGNED";
      } catch (error) {
        if (
          isPersistenceErrorWithCodes(error, [
            "MENTOR_NOT_AVAILABLE",
            "MENTOR_NOT_FOUND",
          ])
        ) {
          keepContextForRetry = true;
          return "MENTOR_NOT_AVAILABLE";
        }

        if (isPersistenceErrorWithCodes(error, ["PROCESS_LOCK_INVALID"])) {
          return "CLAIM_LOST";
        }

        if (isPersistenceErrorWithCodes(error, ["PROCESS_NOT_DUE"])) {
          return "ALREADY_ASSIGNED";
        }

        if (
          isPersistenceErrorWithCodes(error, [
            "ASSIGNMENT_NOT_FOUND",
            "INITIAL_MATCHING_PROCESS_NOT_FOUND",
          ])
        ) {
          return "NOT_FOUND";
        }

        throw error;
      } finally {
        if (!keepContextForRetry) {
          processContextMap.delete(params.processId);
        }
      }
    },

    async finalizeInitialMatchingWithoutMentor(params) {
      const effectiveNow = resolveEffectiveNow(params.processId);

      try {
        await persistence.finalizeInitialMatchingWithoutMentor({
          assignmentId: params.assignmentId,
          processLockToken: params.claimToken,
          now: effectiveNow,
        });

        return "UNFULFILLED";
      } catch (error) {
        if (isPersistenceErrorWithCodes(error, ["PROCESS_LOCK_INVALID"])) {
          return "CLAIM_LOST";
        }

        if (
          isPersistenceErrorWithCodes(error, [
            "PROCESS_NOT_DUE",
            "INITIAL_MATCHING_PROCESS_NOT_FOUND",
            "ASSIGNMENT_NOT_FOUND",
          ])
        ) {
          return "ALREADY_FINALIZED";
        }

        throw error;
      } finally {
        processContextMap.delete(params.processId);
      }
    },

    async releaseInitialMatchingClaim(params) {
      const assignmentId = await resolveAssignmentId(params.processId);
      const effectiveNow = resolveEffectiveNow(params.processId);

      if (assignmentId === null) {
        processContextMap.delete(params.processId);
        return "ALREADY_FINALIZED";
      }

      try {
        const result = await persistence.releaseInitialMatchingClaim({
          assignmentId,
          processLockToken: params.claimToken,
          now: effectiveNow,
        });

        return result.outcome;
      } finally {
        processContextMap.delete(params.processId);
      }
    },
  };
}
